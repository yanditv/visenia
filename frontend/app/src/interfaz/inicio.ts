/// <reference types="vite/client" />

import {
  Apple,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  Download,
  Flame,
  GraduationCap,
  Hand,
  Hash,
  Heart,
  HeartHandshake,
  History,
  LayoutGrid,
  LogOut,
  MapPin,
  MessagesSquare,
  Palette,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  UsersRound,
  X,
  createIcons,
} from 'lucide';
import { instalarCabecera } from './cabecera';

const themeIcons = {
  Apple,
  BookOpen,
  CalendarDays,
  Hand,
  Hash,
  Heart,
  HeartHandshake,
  MapPin,
  MessagesSquare,
  Palette,
  Sparkles,
  UsersRound,
};
const attrs = { 'aria-hidden': 'true', focusable: 'false' };

createIcons({
  icons: {
    ...themeIcons,
    ArrowLeft,
    ArrowRight,
    ChartNoAxesColumnIncreasing,
    ChevronDown,
    Download,
    Flame,
    GraduationCap,
    History,
    LayoutGrid,
    LogOut,
    RefreshCw,
    RotateCcw,
    ScanLine,
    Settings2,
    SlidersHorizontal,
    Target,
    Trophy,
    X,
  },
  attrs,
});

const observer = new MutationObserver((changes) => {
  for (const { target, addedNodes } of changes) {
    if (Array.from(addedNodes).some((node) => node instanceof HTMLElement)) {
      createIcons({ root: target as HTMLElement, icons: themeIcons, attrs });
    }
  }
});
for (const id of ['tematicas-grid', 'map-icon'])
  observer.observe(document.getElementById(id)!, { childList: true });

document.getElementById('skip-content')!.addEventListener('click', (event) => {
  event.preventDefault();
  document.querySelector<HTMLElement>('main:not([hidden]) h1')?.focus();
});
instalarCabecera(document);
if (import.meta.env.VITE_VISENA_AUTHORING === '1') {
  document.getElementById('authoring-tools')!.hidden = false;
}
