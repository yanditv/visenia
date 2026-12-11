param([switch]$Purgar, [switch]$Verificar)
$ErrorActionPreference = 'Stop'
$directorio = Join-Path $env:LOCALAPPDATA 'VisenaLab4'
$identidad = [Security.Principal.WindowsIdentity]::GetCurrent().User
$permitidos = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Visena\Laboratorio' -Name Operadores -ErrorAction SilentlyContinue).Operadores
if ($identidad.Value -notin $permitidos) {
    throw 'Esta cuenta no está habilitada. El administrador debe registrar su SID según el manual del laboratorio.'
}
if (-not (Test-Path -LiteralPath $directorio)) {
    $null = New-Item -ItemType Directory -Path $directorio
    $seguridad = Get-Acl -LiteralPath $directorio
    $seguridad.SetOwner($identidad)
    $seguridad.SetAccessRuleProtection($true, $false)
    $regla = [Security.AccessControl.FileSystemAccessRule]::new($identidad,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
    $seguridad.AddAccessRule($regla)
    Set-Acl -LiteralPath $directorio -AclObject $seguridad
}
Push-Location $PSScriptRoot
try {
    $opciones = @()
    if ($Purgar) { $opciones += '--purgar' }
    if ($Verificar) { $opciones += '--verificar' }
    & ./.venv/Scripts/python.exe -m scripts.laboratorio_visual $directorio @opciones
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
