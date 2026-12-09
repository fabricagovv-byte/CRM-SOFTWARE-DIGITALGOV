// Ícones do menu: o nome vem do banco (tabela modulos.icone)
import {
  ArrowDownCircle, ArrowUpCircle, BarChart3, Bell, Boxes, Building2, Circle, FileBarChart, FileSignature, FileText,
  Filter, Gavel, Landmark, LayoutDashboard, ListChecks, MapPin, Printer, Receipt, RefreshCw, Ruler, ScanLine, Settings,
  ShieldCheck, TrendingUp, Upload, Users, type LucideProps,
} from 'lucide-react';

const MAPA = {
  ArrowDownCircle, ArrowUpCircle, BarChart3, Bell, Boxes, Building2, FileBarChart, FileSignature, FileText, Filter,
  Gavel, Landmark, LayoutDashboard, ListChecks, MapPin, Printer, Receipt, RefreshCw, Ruler, ScanLine, Settings, ShieldCheck,
  TrendingUp, Upload, Users,
} as const;

export function Icone({ nome, ...p }: { nome: string } & LucideProps) {
  const C = (MAPA as Record<string, typeof Circle>)[nome] ?? Circle;
  return <C {...p} />;
}
