import antigravityLogo from '@renderer/assets/providers/google-antigravity.svg'
import opencodeLogo from '@renderer/assets/providers/opencode.svg'
import opencodeDarkLogo from '@renderer/assets/providers/opencode-dark.svg'
import claudeLogo from '@renderer/assets/providers/claude-code.svg'
import codexLogo from '@renderer/assets/providers/codex.svg'
import grokLogo from '@renderer/assets/providers/grok.svg'
import piLogo from '@renderer/assets/providers/pi.svg'
import { cn } from '@renderer/lib/utils'
import type { AcpProviderAccent, AcpProviderId } from '../../../shared/contract'

const providerLogos = {
  antigravity: antigravityLogo,
  opencode: opencodeLogo,
  claude: claudeLogo,
  codex: codexLogo,
  grok: grokLogo,
  pi: piLogo
} satisfies Record<AcpProviderId, string>

export const providerAccentChoices = [
  'neutral',
  'blue',
  'violet',
  'green',
  'amber',
  'rose'
] as const satisfies ReadonlyArray<AcpProviderAccent>

export const providerAccentSwatches = {
  neutral: 'bg-muted-foreground/50',
  blue: 'bg-blue-500',
  violet: 'bg-violet-500',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500'
} satisfies Record<AcpProviderAccent, string>

export function ProviderLogo({
  id,
  className
}: {
  readonly id: AcpProviderId
  readonly className?: string
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-grid size-5 shrink-0 place-items-center', className)}
    >
      {id === 'opencode' ? (
        <>
          <img alt="" className="size-full object-contain dark:hidden" src={opencodeLogo} />
          <img
            alt=""
            className="hidden size-full object-contain dark:block"
            src={opencodeDarkLogo}
          />
        </>
      ) : id === 'claude' || id === 'antigravity' ? (
        <img alt="" className="size-full object-contain" src={providerLogos[id]} />
      ) : (
        <span
          className={cn(
            'mask-contain mask-center mask-no-repeat',
            // Pi's solid square pixels look heavier at the full size.
            id === 'pi' ? 'size-[87.5%]' : 'size-full',
            id === 'codex' ? 'bg-linear-to-b from-[#a9a6ff] to-[#494cff]' : 'bg-foreground'
          )}
          style={{ maskImage: `url("${providerLogos[id]}")` }}
        />
      )}
    </span>
  )
}

export function ProviderAccentDot({
  accent
}: {
  readonly accent: AcpProviderAccent
}): React.JSX.Element | null {
  if (accent === 'neutral') {
    return null
  }
  return (
    <span
      aria-hidden="true"
      className={cn('size-1.5 shrink-0 rounded-full', providerAccentSwatches[accent])}
    />
  )
}
