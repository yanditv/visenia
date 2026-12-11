"""Laboratorio nativo privado de Viseña para cuentas de operadores de Windows."""

import argparse
import getpass
import json
import os
import subprocess
import sys
import tkinter as tk
import webbrowser
import zipfile
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tkinter import filedialog, messagebox, simpledialog, ttk
from uuid import uuid4

from app.contracts.lsec import Attempt, Capture
from app.domain.lsec.lsec_catalog import get_catalog
from scripts.banco_lsec import escribir
from scripts.cohorte_lsec import NEGATIVAS, OBJETIVO, SEUDONIMO, auditar, leer, ruta_muestra


def comprobar_acceso(carpeta):
    """El SID del operador y la ACL heredable protegen el banco incluso fuera de la aplicación."""
    if (
        os.name != "nt"
        or carpeta.resolve() != (Path(os.environ["LOCALAPPDATA"]) / "VisenaLab4").resolve()
    ):
        raise PermissionError(
            "Abre el laboratorio con laboratorio.ps1 desde la cuenta de operador."
        )
    env = dict(os.environ, VISENA_LAB_PATH=str(carpeta))
    cmd = r"""
    $ErrorActionPreference='Stop'
    $d=Get-Item -LiteralPath $env:VISENA_LAB_PATH
    if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 2 }
    $a=Get-Acl -LiteralPath $d.FullName
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
    $permitidos=(Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Visena\Laboratorio' -Name Operadores).Operadores
    if ($sid.Value -notin $permitidos) { exit 5 }
    if (-not $a.AreAccessRulesProtected -or $a.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid) { exit 3 }
    foreach ($r in $a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
      if ($r.AccessControlType -eq 'Allow' -and $r.IdentityReference -ne $sid -and $r.IdentityReference.Value -ne 'S-1-5-18') { exit 4 }
    }
    """
    subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", cmd], env=env, check=True
    )


def asignar_persona(carpeta, persona, sesion, split):
    if not SEUDONIMO.fullmatch(persona) or not SEUDONIMO.fullmatch(sesion) or split not in OBJETIVO:
        raise ValueError(
            "Usa seudónimos de 2 a 48 letras minúsculas, cifras, guiones o subrayados."
        )
    reparto = leer(carpeta / "cohorte.json")
    sesiones = leer(carpeta / "sesiones.json")
    if reparto.get(persona, split) != split or sesiones.get(sesion, persona) != persona:
        raise ValueError("La persona o la sesión ya pertenece a otro grupo.")
    reparto[persona], sesiones[sesion] = split, persona
    escribir(carpeta / "cohorte.json", reparto)
    escribir(carpeta / "sesiones.json", sesiones)


def exportar_aprobadas(carpeta, catalogo, destino=None):
    path = carpeta / "muestras.json"
    filas = auditar(path, catalogo)
    if not filas:
        raise ValueError("Aún no hay tomas aprobadas para exportar.")
    destino = destino or carpeta / ("dataset-" + uuid4().hex + ".zip")
    try:
        with zipfile.ZipFile(destino, "x", zipfile.ZIP_DEFLATED) as z:
            z.writestr("cohorte.json", json.dumps({m["grupo"]: m["particion"] for m, _ in filas}))
            z.writestr("muestras.json", json.dumps([m for m, _ in filas], ensure_ascii=False))
            for m, t in filas:
                t.cargar()
                z.write(t.path, m["archivo"])
    except Exception:
        destino.unlink(missing_ok=True)
        raise
    return destino


def caducar(carpeta):
    ahora = datetime.now(UTC)
    for ficha in carpeta.glob("*.muestra"):
        meta = leer(ficha)
        if meta.get("caduca") and datetime.fromisoformat(meta["caduca"]) <= ahora:
            ruta = carpeta / meta["archivo"]
            if (
                ruta.parent.resolve() != carpeta.resolve()
                or ruta.suffix != ".json"
                or ruta.stem != ficha.stem
            ):
                raise ValueError("Ficha de retención inconsistente.")
            ruta.unlink(missing_ok=True)
            ficha.unlink()
    for registro in carpeta.glob("*.retencion"):
        if datetime.fromisoformat(leer(registro)["caduca"]) <= ahora:
            # Sólo artefactos emitidos dentro de este banco privado.
            destino = registro.with_suffix("")
            if destino.is_dir():
                for nombre in (
                    "checkpoint.pt",
                    "modelo.onnx",
                    "modelo.json",
                    "validacion.json",
                    "prueba.json",
                ):
                    (destino / nombre).unlink(missing_ok=True)
                destino.rmdir()
            else:
                destino.unlink(missing_ok=True)
            registro.unlink()


class Laboratorio:
    def __init__(self, root, carpeta):
        self.root, self.dir = root, carpeta
        self.catalogo = get_catalog()
        self.operador = getpass.getuser()
        self.proceso = None
        for nombre in ("cohorte.json", "sesiones.json"):
            if not (carpeta / nombre).exists():
                escribir(carpeta / nombre, {})
        self.config = dict(
            personas=15,
            repeticiones=6,
            dias=90,
            persona="",
            sesion="",
            split="entrenamiento",
            clase=next(iter(self.catalogo.references)),
        )
        if (carpeta / "sesion.json").exists():
            self.config.update(leer(carpeta / "sesion.json"))
        self.v = {k: tk.StringVar(root, str(val)) for k, val in self.config.items()}
        self.permiso = tk.StringVar()
        self.consentimiento = tk.BooleanVar()
        self.auto = tk.BooleanVar(value=True)
        self.motor = tk.StringVar(value="gru")
        self.estado = tk.StringVar(value="Banco privado · " + self.operador)
        root.title("Viseña · Laboratorio de reconocimiento")
        root.geometry("990x690")
        icono = (
            Path(__file__).resolve().parents[2]
            / "frontend/app/public/brand/favicons/favicon-32x32.png"
        )
        if icono.is_file():
            root.iconphoto(True, tk.PhotoImage(master=root, file=str(icono)))
        estilo = ttk.Style(root)
        estilo.configure("TNotebook.Tab", padding=(15, 9))
        estilo.configure("TButton", padding=(9, 9))
        estilo.configure("Treeview", rowheight=32)
        estilo.map(
            "Treeview", background=[("selected", "#fff0f2")], foreground=[("selected", "#1a1a1a")]
        )
        estilo.map("TNotebook.Tab", foreground=[("selected", "#c50d29")])
        self.tabs = ttk.Notebook(root)
        self.tabs.pack(fill="both", expand=True, padx=16, pady=12)
        self.paginas = {}
        for nombre in ("Captura", "Revisión", "Cobertura", "Entrenamiento"):
            page = ttk.Frame(self.tabs, padding=18)
            self.tabs.add(page, text=nombre)
            self.paginas[nombre] = page
        p = self.paginas["Captura"]

        def campo(label, var, opciones=None):
            fila = ttk.Frame(p)
            fila.pack(fill="x", pady=4)
            ttk.Label(fila, text=label, width=29).pack(side="left")
            entrada = (
                ttk.Combobox(fila, textvariable=var, values=opciones, state="readonly")
                if opciones
                else ttk.Entry(fila, textvariable=var)
            )
            entrada.pack(fill="x", expand=True)
            return entrada

        for k, title in (("persona", "Participante"), ("sesion", "Sesión")):
            campo(title, self.v[k])
        for campo_consentido in ("persona", "sesion", "dias"):
            self.v[campo_consentido].trace_add("write", lambda *_: self.consentimiento.set(False))
        campo("Cohorte", self.v["split"], list(OBJETIVO))
        campo(
            "Seña o muestra negativa",
            self.v["clase"],
            [*self.catalogo.references, *sorted(NEGATIVAS)],
        )
        campo("Objetivo de participantes", self.v["personas"])
        campo("Repeticiones por seña", self.v["repeticiones"])
        campo("Retención en días", self.v["dias"])
        campo("Constancia de permiso", self.permiso)
        ttk.Checkbutton(
            p,
            text="La persona autoriza guardar puntos de manos, cuerpo y expresiones durante este plazo.",
            variable=self.consentimiento,
        ).pack(anchor="w", pady=5)
        ttk.Checkbutton(
            p, text="Cuenta regresiva y repeticiones automáticas", variable=self.auto
        ).pack(anchor="w")
        self.buttons(
            p,
            [
                ("Guardar sesión", self.guardar),
                ("Ver referencia", self.referencia),
                ("Comparar dos guías", self.comparar_guias),
                ("Grabar serie", self.grabar),
                ("Repetir una toma", lambda: self.grabar(1)),
            ],
        )
        p = self.paginas["Revisión"]
        self.revision = self.tabla(p, ("archivo", "seña", "persona", "sesión", "estado"))
        self.revision.bind("<<TreeviewSelect>>", self.mostrar_calidad)
        self.buttons(
            p,
            [
                ("Reproducir y aprobar", self.aprobar),
                ("Rechazar", self.rechazar),
                ("Comparar anatomía", self.comparar),
                ("Importar lote", self.importar),
                ("Examinar imagen estática", self.estatica),
            ],
        )
        self.buttons(
            p,
            [
                ("Reproducir puntos", self.reproducir),
                ("Editar tramo y aprobar", lambda: self.aprobar(True)),
                ("Importar intervalos anotados", self.intervalos),
            ],
        )
        p = self.paginas["Cobertura"]
        self.cobertura = self.tabla(
            p,
            (
                "seña",
                "entrenamiento",
                "validación",
                "prueba",
                "participantes",
                "meta cumplida",
                "pendientes",
                "objetivo",
            ),
        )
        self.buttons(p, [("Actualizar", self.refrescar), ("Exportar aprobadas", self.exportar)])
        p = self.paginas["Entrenamiento"]
        ttk.Combobox(
            p,
            textvariable=self.motor,
            values=("gru", "lstm", "tcn", "siamesa", "hibrido"),
            state="readonly",
        ).pack(anchor="w")
        self.historia = self.tabla(
            p, ("versión", "arquitectura", "F1 validación", "rechazo", "prueba")
        )
        self.buttons(
            p,
            [
                ("Entrenar candidato", self.entrenar),
                ("DTW en validación", self.comparar_dtw),
                ("Evaluar modelo congelado", self.evaluar),
                ("Abrir métricas", self.metricas),
            ],
        )
        ttk.Label(root, textvariable=self.estado, wraplength=920).pack(fill="x", padx=18, pady=8)
        self.refrescar()
        self.root.protocol("WM_DELETE_WINDOW", self.cerrar)
        self.root.after(60000, self.mantenimiento)

    def mantenimiento(self):
        if self.proceso is None:
            self.refrescar()
        self.root.after(60000, self.mantenimiento)

    def cerrar(self):
        if self.proceso is not None:
            self.estado.set("Termina la operación antes de cerrar. ESC detiene la captura.")
            return
        self.root.destroy()

    def tabla(self, p, cols):
        tree = ttk.Treeview(p, columns=cols, show="headings", selectmode="browse")
        for k in cols:
            tree.heading(k, text=k.capitalize())
            tree.column(k, width=135, stretch=True)
        scroll = ttk.Scrollbar(p, command=tree.yview)
        tree.configure(yscrollcommand=scroll.set)
        scroll.pack(side="right", fill="y")
        tree.pack(fill="both", expand=True)
        return tree

    def buttons(self, p, acciones):
        fila = ttk.Frame(p)
        fila.pack(fill="x", pady=10)
        for label, fn in acciones:

            def action(fn=fn):
                try:
                    if self.proceso:
                        raise ValueError("Hay una operación en curso.")
                    fn()
                except Exception as e:
                    messagebox.showerror("Laboratorio", str(e), parent=self.root)

            ttk.Button(fila, text=label, command=action).pack(side="left", padx=3)

    def guardar(self):
        config = {k: v.get().strip() for k, v in self.v.items()}
        for k in ("personas", "repeticiones", "dias"):
            config[k] = int(config[k])
            if not 1 <= config[k] <= 3650:
                raise ValueError("Objetivo o plazo fuera de rango.")
        asignar_persona(self.dir, config["persona"], config["sesion"], config["split"])
        self.config = config
        escribir(self.dir / "sesion.json", config)
        self.refrescar()
        self.estado.set("Sesión guardada.")

    def referencia(self):
        ref = self.catalogo.references.get(self.v["clase"].get())
        if not ref:
            raise ValueError("Selecciona una seña.")
        webbrowser.open(ref.source)

    def comparar_guias(self):
        from scripts.vista_anatomica import comparar

        ref = self.catalogo.references.get(self.v["clase"].get())
        if ref is None:
            raise ValueError("Selecciona primero la guía de referencia.")
        ventana = tk.Toplevel(self.root)
        ventana.title("Comparar con " + ref.gloss)
        opciones = {r.gloss: r for r in self.catalogo.references.values() if r.id != ref.id}
        segunda = tk.StringVar(ventana, value=next(iter(opciones)))
        ttk.Combobox(ventana, textvariable=segunda, values=list(opciones), state="readonly").pack(
            padx=12, pady=8
        )

        def abrir():
            otra = opciones[segunda.get()]
            ventana.destroy()
            comparar(self.root, ref, Capture.model_validate(otra.capture_data), otra.gloss)

        ttk.Button(ventana, text="Comparar", command=abrir).pack(pady=8)

    def grabar(self, cantidad=None):
        if not self.consentimiento.get() or not self.permiso.get().strip():
            raise ValueError("Registra la constancia y confirma el consentimiento.")
        self.guardar()
        c = self.config
        if cantidad is None:
            recogidas = sum(
                m["grupo"] == c["persona"]
                and (m["esperada"] or m.get("negativa")) == c["clase"]
                and m.get("estado") in ("pendiente", "aprobada")
                for m in self.fichas.values()
            )
            cantidad = max(0, c["repeticiones"] - recogidas)
            if not cantidad:
                self.estado.set("Serie completa. Revisa las muestras o pulsa Repetir una toma.")
                return
        args = [
            "capturar",
            self.dir,
            "--grupo",
            c["persona"],
            "--sesion",
            c["sesion"],
            "--licencia",
            self.permiso.get(),
            "--consentimiento",
            "--retencion-dias",
            str(c["dias"]),
            "--tomas",
            str(cantidad),
            "--clase" if c["clase"] in self.catalogo.references else "--negativa",
            c["clase"],
        ]
        if self.auto.get():
            args.append("--automatico")
        self.ejecutar("banco_lsec", args)

    def ejecutar(self, modulo, args):
        import tempfile

        salida = tempfile.TemporaryFile(mode="w+b", dir=self.dir)
        try:
            self.proceso = subprocess.Popen(
                [sys.executable, "-m", "scripts." + modulo, *map(str, args)],
                cwd=Path(__file__).resolve().parents[1],
                stdout=salida,
                stderr=salida,
            )
        except Exception:
            salida.close()
            raise
        self.estado.set("Operación en curso…")

        def revisar():
            if self.proceso.poll() is None:
                self.root.after(300, revisar)
                return
            ok = self.proceso.returncode == 0
            self.proceso = None
            salida.seek(0)
            detalle = salida.read().decode(errors="replace").strip().splitlines()
            salida.close()
            self.refrescar()
            self.estado.set(
                "Operación completada."
                if ok
                else (detalle[-1] if detalle else "La operación falló.")
            )

        self.root.after(300, revisar)

    def refrescar(self):
        caducar(self.dir)
        self.fichas = {p.stem: leer(p) for p in sorted(self.dir.glob("*.muestra"))}
        seleccion = {t: t.selection() for t in (self.revision, self.cobertura, self.historia)}
        for tree in seleccion:
            tree.delete(*tree.get_children())
        for id, m in self.fichas.items():
            self.revision.insert(
                "",
                "end",
                id,
                values=(
                    id[:12],
                    m["esperada"] or m.get("negativa"),
                    m["grupo"],
                    m["sesion"],
                    m.get("estado", "pendiente"),
                ),
            )
        for k, ref in self.catalogo.references.items():
            fichas = [m for m in self.fichas.values() if m["esperada"] == k]
            aptas = [m for m in fichas if m.get("estado") == "aprobada"]
            por_persona = Counter(m["grupo"] for m in aptas)
            por_cohorte = [sum(m["particion"] == split for m in aptas) for split in OBJETIVO]
            self.cobertura.insert(
                "",
                "end",
                k,
                values=(
                    ref.gloss,
                    *por_cohorte,
                    len(por_persona),
                    sum(n >= self.config["repeticiones"] for n in por_persona.values()),
                    sum(m.get("estado") == "pendiente" for m in fichas),
                    self.config["personas"] * self.config["repeticiones"],
                ),
            )
        for path in sorted(self.dir.glob("modelo-*/modelo.json")):
            f = leer(path)
            r = leer(path.parent / "validacion.json")
            self.historia.insert(
                "",
                "end",
                path.parent.name,
                values=(
                    path.parent.name,
                    f["motor"],
                    r["macro"]["f1"],
                    r["rechazo_ajenas"],
                    "Disponible" if (path.parent / "prueba.json").exists() else "Reservada",
                ),
            )
        escribir(self.dir / "muestras.json", list(self.fichas.values()))
        for tree, filas in seleccion.items():
            if filas and tree.exists(filas[0]):
                tree.selection_set(filas[0])

    def elegida(self, tree):
        if not tree.selection():
            raise ValueError("Selecciona una fila.")
        return tree.selection()[0]

    def mostrar_calidad(self, *_):
        if self.revision.selection():
            meta = self.fichas[self.elegida(self.revision)]
            calidad = meta.get("calidad", {})
            self.estado.set(
                f"{meta['archivo']} · {calidad.get('cuadros', '—')} cuadros · Cobertura de torso: {calidad.get('cobertura_torso', '—')} · {meta.get('estado', 'pendiente')}"
            )

    def reproducir(self):
        self.ejecutar("banco_lsec", ["ver", self.dir / (self.elegida(self.revision) + ".muestra")])

    def aprobar(self, editar=False):
        id = self.elegida(self.revision)
        limites = []
        if editar:
            for flag, label in (("--inicio", "Primer cuadro"), ("--fin", "Último cuadro")):
                valor = simpledialog.askinteger(
                    "Tramo lingüístico", label + " (desde 0)", minvalue=0, parent=self.root
                )
                if valor is None:
                    return
                limites.extend([flag, str(valor)])
        variante = simpledialog.askstring(
            "Revisión", "Variante lingüística observada (opcional):", parent=self.root
        )
        if variante is not None:
            self.ejecutar(
                "banco_lsec",
                [
                    "aprobar",
                    self.dir / (id + ".muestra"),
                    "--revisor",
                    self.operador,
                    "--variante",
                    variante,
                    *limites,
                ],
            )

    def rechazar(self):
        id = self.elegida(self.revision)
        motivo = simpledialog.askstring("Rechazar", "Motivo de rechazo:", parent=self.root)
        if motivo:
            self.ejecutar(
                "banco_lsec",
                [
                    "rechazar",
                    self.dir / (id + ".muestra"),
                    "--revisor",
                    self.operador,
                    "--motivo",
                    motivo,
                ],
            )

    def comparar(self):
        meta = self.fichas[self.elegida(self.revision)]
        ref = self.catalogo.references.get(self.v["clase"].get())
        if ref is None:
            raise ValueError("Elige la guía de comparación en Captura.")
        from scripts.vista_anatomica import comparar

        comparar(
            self.root,
            ref,
            Attempt.model_validate_json(ruta_muestra(self.dir, meta["archivo"]).read_bytes()),
        )

    def importar(self):
        path = filedialog.askopenfilename(filetypes=[("Manifiesto autorizado", "*.json")])
        if path:
            self.ejecutar(
                "banco_lsec",
                ["importar", path, self.dir, "--retencion-dias", str(self.config["dias"])],
            )

    def estatica(self):
        from PIL import ImageTk

        from scripts.vista_anatomica import imagen_estatica

        path = filedialog.askopenfilename(
            filetypes=[("Imagen autorizada", "*.jpg *.jpeg *.png *.webp")]
        )
        if not path:
            return
        img, texto = imagen_estatica(path)
        foto = ImageTk.PhotoImage(img)
        ventana = tk.Toplevel(self.root)
        ventana.title("Configuración estática · revisión auxiliar")
        label = ttk.Label(ventana, image=foto)
        label.image = foto
        label.pack()
        ttk.Label(ventana, text=texto, wraplength=700).pack(pady=8)

    def intervalos(self):
        path = filedialog.askopenfilename(
            filetypes=[("Intervalos con permiso y revisión LSEC", "*.json")]
        )
        if path:
            self.ejecutar("segmentos_revisados", [path, self.dir, str(self.config["dias"])])

    def retencion(self, destino):
        fechas = [
            datetime.fromisoformat(m["caduca"]) for m in self.fichas.values() if m.get("caduca")
        ]
        corta = datetime.now(UTC) + timedelta(days=self.config["dias"])
        registro = Path(str(destino) + ".retencion")
        if registro.is_file():
            fechas.append(datetime.fromisoformat(leer(registro)["caduca"]))
        escribir(registro, {"caduca": min([corta, *fechas]).isoformat()})

    def exportar(self):
        self.refrescar()
        destino = self.dir / ("dataset-" + uuid4().hex + ".zip")
        self.retencion(destino)
        exportar_aprobadas(self.dir, self.catalogo, destino)
        self.estado.set("Dataset exportado en " + str(destino))

    def entrenar(self):
        self.refrescar()
        destino = self.dir / ("modelo-" + uuid4().hex[:12])
        self.retencion(destino)
        self.ejecutar(
            "red_lsec",
            ["entrenar", self.dir / "muestras.json", destino, "--motor", self.motor.get()],
        )

    def comparar_dtw(self):
        self.refrescar()
        manifiesto = self.dir / "muestras.json"
        if not any(
            m["particion"] == "validacion"
            for m, _ in auditar(manifiesto, self.catalogo, leer_prueba=False)
        ):
            raise ValueError("Aún no hay muestras aprobadas de validación.")
        destino = self.dir / "dtw-validacion.json"
        self.retencion(destino)
        self.ejecutar(
            "comparar_motores",
            [manifiesto, destino, "--motor", "vecino", "--particion", "validacion", "--anatomia"],
        )

    def evaluar(self):
        destino = self.dir / self.elegida(self.historia)
        if messagebox.askyesno(
            "Prueba reservada", "¿Confirmas que la selección del modelo está congelada?"
        ):
            self.retencion(destino)
            self.ejecutar("red_lsec", ["evaluar", self.dir / "muestras.json", destino])

    def metricas(self):
        destino = self.dir / self.elegida(self.historia)
        path = (
            destino / "prueba.json"
            if (destino / "prueba.json").exists()
            else destino / "validacion.json"
        )
        os.startfile(path)


def main():
    import msvcrt

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("carpeta", type=Path)
    p.add_argument("--purgar", action="store_true")
    p.add_argument("--verificar", action="store_true")
    args = p.parse_args()
    comprobar_acceso(args.carpeta)
    with (args.carpeta / ".operador.lock").open("a+b") as lock:
        lock.seek(0)
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        if args.purgar:
            caducar(args.carpeta)
            escribir(
                args.carpeta / "muestras.json",
                [leer(p) for p in sorted(args.carpeta.glob("*.muestra"))],
            )
            return
        root = tk.Tk()
        if args.verificar:
            root.withdraw()
        Laboratorio(root, args.carpeta)
        if args.verificar:
            root.destroy()
            print("Acceso, catálogo y paneles verificados.")
            return
        root.mainloop()


if __name__ == "__main__":
    main()
