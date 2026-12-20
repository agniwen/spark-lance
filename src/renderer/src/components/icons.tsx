import {
  DIconArchive,
  DIconArrowDown,
  DIconArrowLeft,
  DIconArrowUp,
  DIconAtSign,
  DIconBolt,
  DIconBot,
  DIconBox,
  DIconBraces,
  DIconCheck,
  DIconChevronDown,
  DIconChevronRight,
  DIconChevronUpDown,
  DIconClose,
  DIconCopy,
  DIconError,
  DIconFileDiff,
  DIconFolder,
  DIconFolderOpen,
  DIconFolderPlus,
  DIconFolderTree,
  DIconGitBranch,
  DIconGitFork,
  DIconGripVertical,
  DIconInfo,
  DIconKeyboard,
  DIconList,
  DIconLoader,
  DIconMessageCircleMore,
  DIconMinus,
  DIconMoreHorizontal,
  DIconPenLine,
  DIconPlus,
  DIconRefreshCw,
  DIconRotateCcw,
  DIconSearch,
  DIconSendClock,
  DIconSettings,
  DIconSidebar,
  DIconSquareDashed,
  DIconSquarePen,
  DIconSquareTerminal,
  DIconStar,
  DIconSuccess,
  DIconTrash,
  DIconUndo,
  DIconWarning
} from '@dokedu/icons/react'
import type { Icon as DokeduIcon } from '@dokedu/icons/react'
import type { ComponentProps } from 'react'

export interface IconProps extends ComponentProps<'svg'> {
  size?: number | string
}

export type IconComponent = (props: IconProps) => React.JSX.Element

function withIconDefaults(Icon: DokeduIcon): IconComponent {
  return function AppIcon({ size, width, height, ...props }) {
    const resolvedSize = size ?? 16
    return (
      <Icon
        height={height ?? resolvedSize}
        strokeWidth={1.25}
        width={width ?? resolvedSize}
        {...props}
      />
    )
  }
}

export const AgentIcon = withIconDefaults(DIconBot)
export const ArchiveIcon = withIconDefaults(DIconArchive)
export const ArrowDownIcon = withIconDefaults(DIconArrowDown)
export const ArrowLeftIcon = withIconDefaults(DIconArrowLeft)
export const ArrowUpIcon = withIconDefaults(DIconArrowUp)
export const BracesIcon = withIconDefaults(DIconBraces)
export const ChatIcon = withIconDefaults(DIconMessageCircleMore)
export const CheckIcon = withIconDefaults(DIconCheck)
export const ChevronDownIcon = withIconDefaults(DIconChevronDown)
export const ChevronGrabberVerticalIcon = withIconDefaults(DIconChevronUpDown)
export const ChevronRightIcon = withIconDefaults(DIconChevronRight)
export const CircleCheckFilledIcon = withIconDefaults(DIconSuccess)
export const CircleCrossIcon = withIconDefaults(DIconError)
export const CloseIcon = withIconDefaults(DIconClose)
export const CopyIcon = withIconDefaults(DIconCopy)
export const FolderIcon = withIconDefaults(DIconFolder)
export const FolderOpenIcon = withIconDefaults(DIconFolderOpen)
export const FolderPlusIcon = withIconDefaults(DIconFolderPlus)
export const GitBranchIcon = withIconDefaults(DIconGitBranch)
export const InfoCircleIcon = withIconDefaults(DIconInfo)
export const KeyboardIcon = withIconDefaults(DIconKeyboard)
export const LightningBoltIcon = withIconDefaults(DIconBolt)
export const ListIcon = withIconDefaults(DIconList)
export const ListTreeIcon = withIconDefaults(DIconFolderTree)
export const LoaderIcon = withIconDefaults(DIconLoader)
export const MentionIcon = withIconDefaults(DIconAtSign)
export const MinusIcon = withIconDefaults(DIconMinus)
export const ModelIcon = withIconDefaults(DIconBox)
export const MoreIcon = withIconDefaults(DIconMoreHorizontal)
export const NewChatIcon = withIconDefaults(DIconSquarePen)
export const NewPanelIcon = withIconDefaults(DIconSquareDashed)
export const PlusIcon = withIconDefaults(DIconPlus)
export const PlusMinusSquareIcon = withIconDefaults(DIconFileDiff)
export const RefreshIcon = withIconDefaults(DIconRefreshCw)
export const ResetIcon = withIconDefaults(DIconRotateCcw)
export const SearchIcon = withIconDefaults(DIconSearch)
export const SettingsIcon = withIconDefaults(DIconSettings)
export const SidebarIcon = withIconDefaults(DIconSidebar)
export const StarIcon = withIconDefaults(DIconStar)
export const EditIcon = withIconDefaults(DIconPenLine)
export const GripIcon = withIconDefaults(DIconGripVertical)
export const QueueIcon = withIconDefaults(DIconSendClock)
export const UndoIcon = withIconDefaults(DIconUndo)
export const TerminalSquareIcon = withIconDefaults(DIconSquareTerminal)
export const TrashIcon = withIconDefaults(DIconTrash)
export const WarningIcon = withIconDefaults(DIconWarning)
export const WorktreeIcon = withIconDefaults(DIconGitFork)
