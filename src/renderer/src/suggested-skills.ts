import {
  BugIcon,
  FilesIcon,
  FileUserIcon,
  HandshakeIcon,
  type LucideIcon,
  MessagesSquareIcon,
  PaletteIcon,
  PenLineIcon,
  ReceiptTextIcon,
  SearchIcon,
  SparklesIcon
} from 'lucide-react'

// Widely used skills that work in Gareel: no scripts, and a licence that allows use. They stay with their makers:
// each link names one exact version, so a later change by the maker does not reach users unseen.
// folder: the name the skill gets when added.
export const suggestedSkills: { folder: string; name: string; description: string; icon: LucideIcon; source: string }[] = [
  {
    folder: 'grilling',
    name: 'Think it through',
    description: 'Asks you the right questions about a plan or decision',
    icon: MessagesSquareIcon,
    source: 'https://github.com/mattpocock/skills/tree/03e803c058c5ce2c73de44cf0ebadb3945e136a4/skills/productivity/grilling'
  },
  {
    folder: 'file-organizer',
    name: 'Tidy a folder',
    description: 'Proposes folders and names, then sorts your files',
    icon: FilesIcon,
    source: 'https://github.com/ComposioHQ/awesome-claude-skills/tree/be2a406907dbc61b73e6827ded415c96139d13a2/file-organizer'
  },
  {
    folder: 'invoice-organizer',
    name: 'Sort invoices and receipts',
    description: 'Renames and sorts them, with a list for your bookkeeping',
    icon: ReceiptTextIcon,
    source: 'https://github.com/ComposioHQ/awesome-claude-skills/tree/be2a406907dbc61b73e6827ded415c96139d13a2/invoice-organizer'
  },
  {
    folder: 'summarize-meeting',
    name: 'Meeting notes',
    description: 'Turns a transcript or rough notes into decisions and actions',
    icon: HandshakeIcon,
    source: 'https://github.com/phuryn/pm-skills/tree/9af7bfd0bc47fdad43c2eaa7a43cd13918e7aaef/pm-execution/skills/summarize-meeting'
  },
  {
    folder: 'resume-tailor',
    name: 'Tailor your resume',
    description: 'Fits your resume to a job opening, without making things up',
    icon: FileUserIcon,
    source: 'https://github.com/paramchoudhary/resumeskills/tree/74ae19e7c62b0516d1c298328e5544976c12da5d/skills/resume-tailor'
  },
  {
    folder: 'humanizer',
    name: 'Make text sound human',
    description: 'Rewrites text that sounds like AI, and keeps what it says',
    icon: SparklesIcon,
    source: 'https://github.com/blader/humanizer/tree/4440bf266fc1958ed52729e830c0c9139f6dbfc3/skills/humanizer'
  },
  {
    folder: 'copywriting',
    name: 'Write website text',
    description: 'Headlines and text for a homepage, product or price page',
    icon: PenLineIcon,
    source: 'https://github.com/coreyhaines31/marketingskills/tree/47035bbd89c1b472dc54c011189d234d68e9c234/skills/copywriting'
  },
  {
    folder: 'seo-audit',
    name: 'Get found in Google',
    description: 'Checks why a website ranks low and what to fix first',
    icon: SearchIcon,
    source: 'https://github.com/coreyhaines31/marketingskills/tree/47035bbd89c1b472dc54c011189d234d68e9c234/skills/seo-audit'
  },
  {
    folder: 'frontend-design',
    name: 'Design a web page',
    description: 'Gives websites and apps a look of their own',
    icon: PaletteIcon,
    source: 'https://github.com/anthropics/skills/tree/719bc4d770751e89b8937629f83a2f87bcdef070/skills/frontend-design'
  },
  {
    folder: 'code-review-and-quality',
    name: 'Review code',
    description: 'Looks for bugs, risks and needless complexity in changes',
    icon: BugIcon,
    source: 'https://github.com/addyosmani/agent-skills/tree/abeb209c43eb9fff62ab078d48c16d8d11d6257c/skills/code-review-and-quality'
  }
]
