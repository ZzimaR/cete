import { useRef, useState } from 'react'
import { namedCreaturePreset, pickFreshAvatarPreset } from '@cete/contracts/avatars.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { AVATAR_PRESETS, avatarPresetsFor, BotAvatar, LETTER_PRESET, photoSource, resolvePresetId } from '../../components/avatars/avatars.tsx'
import { PhotoEditor, PhotoInput } from '../../components/avatars/PhotoEditor.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

/** Tile colours: every preset's own ocean tone plus DeepSeek blue. */
const SWATCHES = Array.from(new Set(['#4d6bfe', ...AVATAR_PRESETS.map(p => p.color)]))

function presetColor(id: string): string {
  return AVATAR_PRESETS.find(p => p.id === id)?.color ?? SWATCHES[0]!
}

type Kind = 'bot' | 'room'

export function useAvatarDraft(kind: Kind, name: string, allBots: PublicBotRecord[], initial?: PublicBotRecord | null) {
  const initialPreset = initial
    ? (photoSource(initial.avatarPreset) ? initial.avatarPreset! : resolvePresetId(initial.avatarPreset, initial.id) ?? LETTER_PRESET)
    : pickFreshAvatarPreset(kind, allBots, resolvePresetId)
  const [avatarPreset, setAvatarPreset] = useState(initialPreset)
  const [presetTouched, setPresetTouched] = useState(Boolean(initial))
  // Stays on offer while another avatar is being tried.
  const [photo, setPhoto] = useState(photoSource(initialPreset) ? initialPreset : '')
  const [photoFile, setPhotoFile] = useState<File>()
  const photoInput = useRef<HTMLInputElement>(null)
  const [avatarColor, setAvatarColor] = useState(initial?.avatarColor ?? presetColor(initialPreset))
  const avatarSeed = initial?.id ?? 'new'
  const originalColor = initial?.avatarColor?.toLowerCase()
  const colors = originalColor && !SWATCHES.includes(originalColor) ? [...SWATCHES, originalColor] : SWATCHES
  const [avatarEmoji, setAvatarEmoji] = useState(initial?.avatarEmoji ?? '')
  const letter = (avatarEmoji.trim() || name.trim().slice(0, 1) || 'A').toUpperCase()

  const switchKindPreset = (next: Kind) => {
    if (avatarPreset === LETTER_PRESET && next === 'bot' || photoSource(avatarPreset)) return
    const preset = (next === 'bot' ? namedCreaturePreset(name) : undefined) ?? pickFreshAvatarPreset(next, allBots, resolvePresetId)
    setAvatarPreset(preset)
    setAvatarColor(presetColor(preset))
    setPresetTouched(false)
  }

  const choosePreset = (id: string) => {
    setPresetTouched(true)
    if (id === avatarPreset) return
    setAvatarPreset(id)
    if (id !== LETTER_PRESET && !photoSource(id)) setAvatarColor(presetColor(id))
  }

  const suggestForName = (nextName: string) => {
    if (kind !== 'bot' || presetTouched) return
    const preset = namedCreaturePreset(nextName) ?? initialPreset
    if (preset !== avatarPreset) {
      setAvatarPreset(preset)
      setAvatarColor(presetColor(preset))
    }
  }

  const chooseColor = (color: string) => {
    setAvatarColor(color)
    setPresetTouched(true)
  }

  return {
    avatarPreset, avatarColor, avatarSeed, avatarEmoji, letter, colors, photo, photoFile, photoInput,
    editedPreset: presetTouched || initial ? [avatarPreset, avatarColor] : '',
    choosePreset, chooseColor, setPhoto, setPhotoFile, setAvatarEmoji, suggestForName, switchKindPreset,
  }
}

export function AvatarFields({ kind, draft }: { kind: Kind; draft: ReturnType<typeof useAvatarDraft> }) {
  const { avatarPreset, avatarColor, avatarSeed, avatarEmoji, letter, colors, photo, photoFile, photoInput,
    choosePreset, chooseColor, setPhoto, setPhotoFile, setAvatarEmoji } = draft
  return (
    <>
      <div className="cete_field">
        <span className="cete_label">{kind === 'room' ? t("Room avatar") : t("Agent avatar")}</span>
        <div className="cete_av_grid">
          {avatarPresetsFor(kind).map(p => (
            <button
              key={p.id}
              type="button"
              className="cete_av_pick"
              data-active={avatarPreset === p.id}
              aria-pressed={avatarPreset === p.id}
              onClick={() => choosePreset(p.id)}
              title={t(p.name)}
            >
              <BotAvatar preset={p.id} seed={avatarSeed} color={avatarPreset === p.id ? avatarColor : p.color} letter="" size={38} animate={avatarPreset === p.id} />
              {avatarPreset === p.id && <Icon name="check" size={13} />}
              <span>{t(p.name)}</span>
            </button>
          ))}
          {kind === 'bot' && <button
            type="button"
            className="cete_av_pick"
            data-active={avatarPreset === LETTER_PRESET}
            aria-pressed={avatarPreset === LETTER_PRESET}
            onClick={() => choosePreset(LETTER_PRESET)}
            title={t("Letter badge")}
          >
            <BotAvatar preset={LETTER_PRESET} seed={avatarSeed} color={avatarColor} letter={letter} size={38} />
            {avatarPreset === LETTER_PRESET && <Icon name="check" size={13} />}
            <span>{t("Letter")}</span>
          </button>}
          {photo && <button type="button" className="cete_av_pick" data-active={avatarPreset === photo} aria-pressed={avatarPreset === photo}
            title={t("Use this photo")} onClick={() => choosePreset(photo)}>
            <BotAvatar preset={photo} seed={avatarSeed} color={avatarColor} letter={letter} size={38} />
            {avatarPreset === photo && <Icon name="check" size={13} />}
            <span>{t("Photo")}</span>
          </button>}
          <button type="button" className="cete_av_pick" title={t("Choose a photo from this computer")} onClick={() => photoInput.current?.click()}>
            <span className="cete_av_upload" aria-hidden="true"><Icon name="plus" size={17} /></span>
            <span>{photo ? t("New photo") : t("Upload photo")}</span>
          </button>
        </div>
        <PhotoInput inputRef={photoInput} onPick={setPhotoFile} />
        {photoFile && <PhotoEditor file={photoFile} size={256} onAnother={() => photoInput.current?.click()} onClose={() => setPhotoFile(undefined)}
          onDone={next => { setPhoto(next); choosePreset(next); setPhotoFile(undefined) }} />}
      </div>

      {avatarPreset === LETTER_PRESET && <div className="cete_field_grid">
        <div className="cete_field">
          <span className="cete_label">{t("Color")}</span>
          <div className="cete_swatch_row">
            {colors.map(hex => (
              <button
                key={hex}
                type="button"
                className="cete_swatch"
                style={{ backgroundColor: hex }}
                data-active={avatarColor.toLowerCase() === hex.toLowerCase()}
                aria-pressed={avatarColor.toLowerCase() === hex.toLowerCase()}
                onClick={() => chooseColor(hex)}
                aria-label={hex}
              />
            ))}
          </div>
        </div>
        <label className="cete_field">
          <span className="cete_label">{t("Badge text")}</span>
          <input
            className="cete_input"
            value={avatarEmoji}
            onChange={e => setAvatarEmoji(e.target.value)}
            placeholder={t("Defaults to the first letter of the name")}
            maxLength={4}
          />
        </label>
      </div>}
    </>
  )
}
