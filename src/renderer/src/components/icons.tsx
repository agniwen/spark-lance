import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  At,
  Bin,
  Bot,
  Box,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleX,
  Copy,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  GitFork,
  GripVertical,
  Info,
  Keyboard,
  List,
  LoaderCircle,
  MessageMore,
  Minus,
  MoreHorizontal,
  PanelLeft,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SendClock,
  Settings,
  SquareDashed,
  SquareDiff,
  SquarePen,
  SquareTerminal,
  Star,
  TriangleAlert,
  Undo,
  X,
  Zap
} from '@keyline-icons/react'
import type { IconProps } from '@keyline-icons/react'
import { CircleCheck } from '@keyline-icons/react/fill'

export type IconComponent = (props: IconProps) => React.JSX.Element

function withIconDefaults(Icon: IconComponent): IconComponent {
  return function AppIcon(props) {
    return <Icon size={16} strokeWidth={1.75} {...props} />
  }
}

export const AgentIcon = withIconDefaults(Bot)
export const ArchiveIcon = withIconDefaults(Archive)
export const ArrowDownIcon = withIconDefaults(ArrowDown)
export const ArrowLeftIcon = withIconDefaults(ArrowLeft)
export const ArrowUpIcon = withIconDefaults(ArrowUp)
export const BracesIcon = withIconDefaults(Braces)
export const ChatIcon = withIconDefaults(MessageMore)
export const CheckIcon = withIconDefaults(Check)
export const ChevronDownIcon = withIconDefaults(ChevronDown)
export const ChevronGrabberVerticalIcon = withIconDefaults(ChevronsUpDown)
export const ChevronRightIcon = withIconDefaults(ChevronRight)
export const CircleCheckFilledIcon = withIconDefaults(CircleCheck)
export const CircleCrossIcon = withIconDefaults(CircleX)
export const CloseIcon = withIconDefaults(X)
export const CopyIcon = withIconDefaults(Copy)
export const FolderIcon = withIconDefaults(Folder)
export const FolderOpenIcon = withIconDefaults(FolderOpen)
export const FolderPlusIcon = withIconDefaults(FolderPlus)
export const GitBranchIcon = withIconDefaults(GitBranch)
export const InfoCircleIcon = withIconDefaults(Info)
export const KeyboardIcon = withIconDefaults(Keyboard)
export const LightningBoltIcon = withIconDefaults(Zap)
export const ListIcon = withIconDefaults(List)
export const ListTreeIcon = withIconDefaults(FolderTree)
export const LoaderIcon = withIconDefaults(LoaderCircle)
export const MentionIcon = withIconDefaults(At)
export const MinusIcon = withIconDefaults(Minus)
export const ModelIcon = withIconDefaults(Box)
export const MoreIcon = withIconDefaults(MoreHorizontal)
export const NewChatIcon = withIconDefaults(SquarePen)
export const NewPanelIcon = withIconDefaults(SquareDashed)
export const PlusIcon = withIconDefaults(Plus)
export const PlusMinusSquareIcon = withIconDefaults(SquareDiff)
export const RefreshIcon = withIconDefaults(RefreshCw)
export const ResetIcon = withIconDefaults(RotateCcw)
export const SearchIcon = withIconDefaults(Search)
export const SettingsIcon = withIconDefaults(Settings)
export const SidebarIcon = withIconDefaults(PanelLeft)
export const StarIcon = withIconDefaults(Star)
export const EditIcon = withIconDefaults(PenLine)
export const GripIcon = withIconDefaults(GripVertical)
export const QueueIcon = withIconDefaults(SendClock)
export const UndoIcon = withIconDefaults(Undo)
export const TerminalSquareIcon = withIconDefaults(SquareTerminal)
export const TrashIcon = withIconDefaults(Bin)
export const WarningIcon = withIconDefaults(TriangleAlert)
export const WorktreeIcon = withIconDefaults(GitFork)
