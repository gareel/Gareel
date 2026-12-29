import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { BookOpenIcon, FileTextIcon, SquareSlashIcon } from 'lucide-react'
import { Popover } from 'radix-ui'
import { PromptInputTextarea, usePromptInputController } from '@/components/ai-elements/prompt-input'
import { cn } from '@/lib/utils'
import { call } from './api'
import { askedFor, best, type Command, COMMANDS, mention } from './suggest'

type Option = { value: string; label: string; note: string; command?: Command }

// The input box, with suggestions above it: @ for a file of the project, / for a command or a skill.
// A command runs when it is picked. Which ones are offered depends on the chat.
export function MessageBox({
  folder,
  commands,
  onCommand,
  ...props
}: { folder: string | null; commands: Command[]; onCommand: (command: Command) => void } & ComponentProps<typeof PromptInputTextarea>) {
  const { value, setInput } = usePromptInputController().textInput
  const box = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(0)
  const [options, setOptions] = useState<Option[]>([])
  const [index, setIndex] = useState(0)
  // Closed with Escape, until another one is typed.
  const [closed, setClosed] = useState<number | null>(null)
  const found = askedFor(value, Math.min(caret, value.length))
  const asked = found?.kind === 'file' && !folder ? null : found
  const kind = asked?.kind

  // Asked for each time the list opens, so new files are in it.
  useEffect(() => {
    setOptions([])
    setClosed(null)
    if (!kind) return
    let live = true
    const load =
      kind === 'file'
        ? call<string[]>('/project/files', { folder }).then((files) =>
            files.map((path) => ({ value: mention(path), label: path.slice(path.lastIndexOf('/') + 1), note: path.slice(0, path.lastIndexOf('/') + 1) }))
          )
        : call<{ name: string; description: string }[]>('/skills/all', { folder }).then((skills) =>
            skills.map(({ name, description }) => ({ value: `/${name}`, label: name, note: description }))
          )
    load.then((list) => live && setOptions(list)).catch(() => {})
    return () => void (live = false)
  }, [kind, folder])
  useEffect(() => setIndex(0), [kind, asked?.query])

  const own: Option[] = COMMANDS.filter(({ name }) => commands.includes(name)).map(({ name, note }) => ({
    value: `/${name}`,
    label: name,
    note,
    command: name
  }))
  function find(query: string): Option[] {
    if (kind === 'file') return best(options, (item) => item.note + item.label, query)
    const label = (item: Option) => item.label
    // Commands first. A skill with the name of a command cannot be asked for this way.
    const skills = options.filter((item) => !COMMANDS.some(({ name }) => name === item.label))
    return [...(query ? best(own, label, query) : own), ...best(skills, label, query)].slice(0, 8)
  }
  const shown = asked && closed !== asked.start ? find(asked.query) : []

  function pick(option: Option) {
    if (!asked) return
    // /feedback goes on with what to tell.
    if (option.command && option.command !== 'feedback') {
      setInput(value.slice(caret).trimStart())
      return onCommand(option.command)
    }
    const start = `${value.slice(0, asked.start)}${option.value} `
    setInput(start + value.slice(caret).replace(/^ /, ''))
    setCaret(start.length)
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(start.length, start.length)
    })
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!shown.length || event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') setIndex((index + 1) % shown.length)
    else if (event.key === 'ArrowUp') setIndex((index + shown.length - 1) % shown.length)
    else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') pick(shown[index] ?? shown[0])
    else if (event.key === 'Escape') setClosed(asked!.start)
    else return
    event.preventDefault()
  }

  return (
    <Popover.Root open={shown.length > 0}>
      <Popover.Anchor asChild>
        <PromptInputTextarea
          {...props}
          ref={box}
          role="combobox"
          aria-label="Message"
          aria-expanded={shown.length > 0}
          aria-controls="suggestions"
          aria-activedescendant={shown.length ? `suggestion-${index}` : undefined}
          onKeyDown={onKeyDown}
          onChange={(event) => setCaret(event.currentTarget.selectionStart)}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onBlur={() => setClosed(asked?.start ?? null)}
        />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-50 w-[min(28rem,var(--radix-popover-trigger-width))] rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <ul id="suggestions" role="listbox" aria-label={kind === 'file' ? 'Files' : 'Commands and skills'}>
            {shown.map((option, at) => (
              <li
                key={option.value}
                id={`suggestion-${at}`}
                role="option"
                aria-selected={at === index}
                className={cn('flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm', at === index && 'bg-accent')}
                onMouseMove={() => setIndex(at)}
                // Not a click: that would take the focus from the input box first.
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(option)
                }}
              >
                {kind === 'file' ? (
                  <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                ) : option.command ? (
                  <SquareSlashIcon className="size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <BookOpenIcon className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="max-w-[60%] shrink-0 truncate">{option.label}</span>
                <span className="min-w-0 truncate text-xs text-muted-foreground">{option.note}</span>
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
