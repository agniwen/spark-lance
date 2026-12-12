import { useEffect, useRef, useState } from 'react'
import { CommandList } from '@ui-sdk/react/command'
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control'
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack
} from '@ui-sdk/react/slider'
import {
  CheckIcon,
  ChevronDownIcon,
  LightningBoltIcon,
  ModelIcon
} from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem } from '@renderer/components/ui/command'
import { Popover, PopoverPopup, PopoverTrigger } from '@renderer/components/ui/popover'
import { Spinner } from '@renderer/components/ui/spinner'
import { choiceName, effortIndex, effortPosition, reachedEffort } from '@renderer/lib/model-picker'
import type { composerOptions, EffortStop } from '@renderer/lib/model-picker'
import { client } from '@renderer/lib/orpc'
import type { AcpConfigOptionDto } from '../../../../../shared/contract'

type SettingProps = {
  option: AcpConfigOptionDto
  readOnly: boolean
  onSelect: (
    configId: string,
    value: string,
    onSettled?: (options?: Array<AcpConfigOptionDto>) => void
  ) => void
}

function Segments({ option, readOnly, onSelect }: SettingProps) {
  return (
    <SegmentedControl
      aria-label={option.name}
      className="flex min-w-0 flex-wrap gap-0.5 rounded-lg bg-muted p-0.5"
      readOnly={readOnly}
      value={option.currentValue}
      onValueChange={(value) => {
        if (!readOnly && value !== null && value !== option.currentValue) {
          onSelect(option.id, value)
        }
      }}
    >
      {option.options.map((choice) => (
        <SegmentedControlItem
          key={choice.value}
          value={choice.value}
          title={choice.description ?? choice.name}
          className="h-6 min-w-0 flex-auto truncate rounded-md px-2 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-checked:bg-background data-checked:font-medium data-checked:text-foreground data-checked:shadow-sm/10 dark:data-checked:bg-input"
        >
          {choice.name}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

function useReasoningSparks(strength: number) {
  const sparks = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    // Changing the duration would rewind the pattern as the thumb moves.
    sparks.current?.getAnimations()[0]?.updatePlaybackRate(1 + 4 * strength)
  }, [strength])
  return sparks
}

function Reasoning({ option, readOnly, onSelect }: SettingProps) {
  const [preview, setPreview] = useState<{ position: number; dragging: boolean } | null>(null)
  const lastStop = useRef<EffortStop | null>(null)
  const high = option.options.findIndex(
    (item) => item.value.toLowerCase() === 'high' || item.name.toLowerCase() === 'high'
  )
  const current = option.options.findIndex((choice) => choice.value === option.currentValue)
  const max = option.options.length - 1
  const value = preview?.position ?? current
  const label = (position: number) =>
    option.options[Math.round(position)]?.name ?? choiceName(option)
  const discrete = current < 0 || option.options.length < 3
  const sparks = useReasoningSparks(discrete ? 0 : value / max)

  function updateHaptics(position: number) {
    if (high < 0 || readOnly || !navigator.userAgent.includes('Macintosh')) {
      return
    }
    const previous = lastStop.current ?? { index: current }
    const stop = reachedEffort(position, previous)
    lastStop.current = stop
    if (stop.index > high && stop.index !== previous.index) {
      void client.feedback.alignment().catch(() => undefined)
    }
  }

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate text-muted-foreground" title={option.name}>
          {option.name}
        </span>
        {!discrete && (
          <span className="truncate font-medium text-info-foreground">{label(value)}</span>
        )}
      </div>
      {discrete ? (
        <Segments option={option} readOnly={readOnly} onSelect={onSelect} />
      ) : (
        <Slider
          aria-label={option.name}
          value={value}
          max={max}
          step={0.001}
          largeStep={1}
          format={label}
          readOnly={readOnly}
          onValueChange={(position, { reason }) => {
            const dragging = reason === 'drag'
            const next = dragging ? position : effortIndex(position, value, reason)
            updateHaptics(next)
            setPreview({
              position: dragging ? effortPosition(next, high) : next,
              dragging
            })
          }}
          onValueCommit={(position, { reason }) => {
            const index = effortIndex(position, current, reason)
            updateHaptics(index)
            lastStop.current = null
            if (readOnly || index === current || !option.options[index]) {
              setPreview(null)
              return
            }
            // Keep the new position through the gap before the mutation becomes pending.
            setPreview({ position: index, dragging: false })
            onSelect(option.id, option.options[index].value, () => setPreview(null))
          }}
        >
          <SliderControl
            className="h-6 cursor-pointer touch-none rounded-lg bg-input px-3 select-none"
            onLostPointerCapture={() => {
              // A drag back to its starting value ends without a commit.
              lastStop.current = null
              setPreview((last) => (last?.dragging ? null : last))
            }}
          >
            <SliderTrack
              className="reasoning-track relative h-full"
              data-sliding={preview?.dragging || undefined}
            >
              <SliderIndicator className="h-full">
                <span className="reasoning-fill absolute inset-y-0 -start-3 end-0 overflow-hidden rounded-s-lg">
                  <span ref={sparks} className="reasoning-sparks" />
                </span>
              </SliderIndicator>
              <SliderThumb
                aria-label={option.name}
                className="block size-6 cursor-grab rounded-lg border border-black/10 bg-white shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-info data-dragging:cursor-grabbing data-dragging:ring-2 data-dragging:ring-info"
              />
            </SliderTrack>
          </SliderControl>
        </Slider>
      )}
    </div>
  )
}

interface ModelPickerProps {
  settings: ReturnType<typeof composerOptions>
  disabled: boolean
  pending?: { configId: string; value: string }
  onSelect: SettingProps['onSelect']
}

export function ModelPicker({ settings, disabled, pending, onSelect }: ModelPickerProps) {
  const [panel, setPanel] = useState<'closed' | 'open' | 'choosing'>('closed')
  const { model, models, effort, speed } = settings
  if (!model && !effort && !speed) {
    return null
  }
  const speedName = speed && choiceName(speed)
  const accelerated = speed && /^(fast|ultrafast|true|on|priority)$/i.test(speed.currentValue)
  const showSpeed =
    speed && (!model || !/^(standard|default|fast|on|off|true|false)$/i.test(speed.currentValue))
  const name = model && choiceName(model)
  const strength = effort && choiceName(effort)
  const summary = [name, strength, speedName].filter(Boolean).join(' · ')
  const readOnly = !!pending || disabled
  const displayed = (option: AcpConfigOptionDto) =>
    pending?.configId === option.id ? { ...option, currentValue: pending.value } : option

  function chooseModel(value: string) {
    if (readOnly || !model) {
      return
    }
    if (value === model.currentValue) {
      setPanel('closed')
      return
    }
    setPanel('choosing')
    onSelect(model.id, value, (options) => {
      const adjustable = options?.some(
        (item) =>
          (item.kind === 'thought_level' || item.kind === 'speed') && item.options.length > 0
      )
      const next = !options || adjustable ? 'open' : 'closed'
      setPanel((state) => (state === 'choosing' ? next : state))
    })
  }

  return (
    <Popover open={panel !== 'closed'} onOpenChange={(open) => setPanel(open ? 'open' : 'closed')}>
      <PopoverTrigger
        disabled={disabled || (!models.length && !effort && !speed)}
        render={
          <Button
            size="xs"
            variant="ghost"
            aria-label="Model settings"
            aria-description={summary}
            title={summary}
            className="max-w-full min-w-0 gap-1.5 rounded-lg px-2 font-normal text-muted-foreground hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground"
          />
        }
      >
        {accelerated ? (
          <LightningBoltIcon className="size-3.5 fill-current" />
        ) : (
          <ModelIcon className="size-3.5" />
        )}
        {name && <span className="max-w-44 truncate text-foreground">{name}</span>}
        {strength && <span className="max-w-24 truncate text-muted-foreground">{strength}</span>}
        {showSpeed && <span className="max-w-24 truncate text-muted-foreground">{speedName}</span>}
        <ChevronDownIcon className="size-3.5 opacity-60" />
      </PopoverTrigger>
      <PopoverPopup
        aria-label="Model settings"
        aria-busy={!!pending}
        align="start"
        side="top"
        sideOffset={8}
        className="w-72 rounded-2xl p-0 [--picker-height:var(--available-height)] transition-[scale,opacity] data-ending-style:opacity-0 **:data-[slot=scroll-area-content]:min-w-0!"
      >
        {model && models.length > 0 && (
          <Command
            aria-label="Choose model"
            filter="contains"
            defaultValue={model.currentValue}
            onAction={chooseModel}
          >
            <CommandInput aria-label="Search models" placeholder="Search models" />
            <div className="mx-1 mb-1">
              <CommandEmpty className="text-xs not-empty:py-4">No models found</CommandEmpty>
              <CommandList className="max-h-[clamp(4rem,calc(var(--picker-height)-12rem),12rem)] overflow-y-auto overscroll-contain">
                {models.map((choice) => (
                  <CommandItem
                    key={choice.value}
                    value={choice.value}
                    label={choice.name}
                    aria-current={choice.value === model.currentValue || undefined}
                    keywords={[choice.value]}
                    title={choice.description ?? choice.name}
                    className="h-8 gap-2 rounded-lg px-2.5 text-[13px]"
                  >
                    <span className="min-w-0 flex-1 truncate">{choice.name}</span>
                    {pending?.configId === model.id && pending.value === choice.value ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      choice.value === model.currentValue && <CheckIcon className="size-3.5" />
                    )}
                  </CommandItem>
                ))}
              </CommandList>
            </div>
          </Command>
        )}
        {(effort || speed) && (
          <div className="grid gap-3 p-3 not-first:border-t">
            {effort && (
              <Reasoning
                key={model?.currentValue ?? effort.id}
                option={displayed(effort)}
                readOnly={readOnly}
                onSelect={onSelect}
              />
            )}
            {speed && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
                  <LightningBoltIcon className="size-3.5 shrink-0" />
                  <span className="truncate">{speed.name}</span>
                </span>
                <Segments option={displayed(speed)} readOnly={readOnly} onSelect={onSelect} />
              </div>
            )}
          </div>
        )}
      </PopoverPopup>
    </Popover>
  )
}
