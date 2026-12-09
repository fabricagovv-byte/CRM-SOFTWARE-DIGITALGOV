// Envio de imagem (logo, papel timbrado) como data URL, com prévia.
import { ImagePlus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { Botao, useToast } from './ui';

export function lerImagem(arquivo: File, maxBytes = 1_000_000): Promise<string> {
  return new Promise((ok, erro) => {
    if (!/^image\/(png|jpe?g|svg\+xml|webp|gif)$/.test(arquivo.type)) return erro(new Error('Envie uma imagem PNG, JPG, SVG ou WebP'));
    if (arquivo.size > maxBytes) return erro(new Error(`Imagem muito grande (máximo ${Math.round(maxBytes / 1_000_000)} MB)`));
    const l = new FileReader();
    l.onload = () => ok(String(l.result));
    l.onerror = () => erro(new Error('Não foi possível ler a imagem'));
    l.readAsDataURL(arquivo);
  });
}

export function EnviarImagem({ valor, onChange, rotulo = 'Enviar imagem', maxBytes, alturaPrevia = 'h-16', largo }: {
  valor: string | null | undefined; onChange: (v: string | null) => void; rotulo?: string; maxBytes?: number; alturaPrevia?: string; largo?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className={`flex ${alturaPrevia} ${largo ? 'w-full max-w-xl' : 'w-40'} items-center justify-center overflow-hidden rounded-lg border border-dashed border-borda bg-slate-50 dark:border-slate-700 dark:bg-slate-900`}>
        {valor ? <img src={valor} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-xs texto-sec">Sem imagem</span>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try { onChange(await lerImagem(f, maxBytes)); } catch (x) { toast((x as Error).message, 'erro'); }
        }} />
      <Botao variante="secundario" icone={<ImagePlus className="h-4 w-4" />} onClick={() => input.current?.click()}>{rotulo}</Botao>
      {valor && <Botao variante="fantasma" icone={<Trash2 className="h-4 w-4" />} onClick={() => onChange(null)}>Tirar</Botao>}
    </div>
  );
}
