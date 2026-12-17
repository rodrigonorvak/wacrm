'use client';

import { useRef, useState } from 'react';
import { Check, ImagePlus, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { useGlassTheme } from '@/hooks/use-glass-theme';
import { GLASS_WALLPAPER_PRESETS, customWallpaperCss, imageFileToDataUrl, themeModeOf } from '@/lib/glass-theme';
import { Segmented } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';
import { SettingsPanelHead } from './settings-panel-head';
import { SettingsBlock } from './settings-row';

/** Light, dark or whatever the device uses, plus the picture behind the dark look. */
export function AppearancePanel() {
  const t = useTranslations('Settings.appearance');
  const { accountId } = useAuth();
  const { state, update } = useGlassTheme(accountId);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const setWallpaper = (wallpaperId: string, wallpaperCss: string) => {
    if (!update({ wallpaperId, wallpaperCss })) toast.error('A imagem é grande demais para este navegador.');
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      let dataUrl = await imageFileToDataUrl(file);
      if (dataUrl.length > 2_500_000) dataUrl = await imageFileToDataUrl(file, 1280, 0.7);
      setWallpaper('custom', customWallpaperCss(dataUrl));
    } catch {
      toast.error('Não foi possível usar essa imagem. Tente outro arquivo.');
    } finally {
      setUploading(false);
    }
  };

  const tile =
    'relative aspect-[4/3] overflow-hidden rounded-2xl bg-cover bg-center outline-none transition-transform hover:scale-[1.02] focus-visible:ring-2 focus-visible:ring-ring/60';

  return (
    <div>
      <SettingsPanelHead title={t('title')} />
      <div className="space-y-10 max-lg:space-y-3">
        <SettingsBlock>
          <Segmented
            aria-label={t('title')}
            className="max-w-md"
            value={themeModeOf(state)}
            onChange={(mode) => update({ mode })}
            options={[
              { value: 'system', label: 'Automático' },
              { value: 'light', label: 'Claro' },
              { value: 'dark', label: 'Escuro' },
            ]}
          />
          <p className="mt-3 text-sm text-muted-foreground">
            No automático, o CRM acompanha o tema do seu aparelho.
          </p>
        </SettingsBlock>

        {/* The phone's dark look is plain black, so the picture is a computer thing. */}
        {state.active && (
          <SettingsBlock title="Fundo do modo escuro" className="max-lg:hidden">
            <div className="grid grid-cols-3 gap-3 xl:grid-cols-4">
              {GLASS_WALLPAPER_PRESETS.map((preset) => {
                const active = state.wallpaperId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setWallpaper(preset.id, preset.css)}
                    className={cn(tile, active && 'ring-2 ring-white')}
                    style={{ backgroundImage: preset.css }}
                  >
                    <span className="absolute inset-x-3 bottom-2.5 flex items-center justify-between text-left text-sm text-white">
                      {preset.name}
                      {active && <Check className="size-4" />}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className={cn(
                  tile,
                  'flex flex-col items-center justify-center gap-2 bg-field text-sm text-muted-foreground hover:text-foreground',
                  state.wallpaperId === 'custom' && 'text-white ring-2 ring-white',
                )}
                style={state.wallpaperId === 'custom' ? { backgroundImage: state.wallpaperCss } : undefined}
              >
                {uploading ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}
                Minha imagem
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                void upload(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </SettingsBlock>
        )}
      </div>
    </div>
  );
}
