import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Tip } from '@/components/tip'
import { getStroke } from 'perfect-freehand'
import { MoveUpRightIcon, PencilIcon, SquareIcon, TypeIcon, Undo2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

// Draw on an attached image to point the model at what matters: pen, box, arrow and text.
// Shapes are kept in the image's own pixels; the screen shows them as SVG over the image,
// and Done paints the same shapes onto a canvas at full size and returns a PNG.

type Point = [number, number]
type Shape =
  | { kind: 'pen'; color: string; points: Point[] }
  | { kind: 'box'; color: string; from: Point; to: Point }
  | { kind: 'arrow'; color: string; from: Point; to: Point }
  | { kind: 'text'; color: string; at: Point; text: string }
type Tool = 'pen' | 'box' | 'arrow' | 'text'

const COLORS = [
  { name: 'Red', value: '#ef4444' },
  { name: 'Amber', value: '#f59e0b' },
  { name: 'Blue', value: '#3b82f6' }
]
const TOOLS: { tool: Tool; label: string; Icon: typeof PencilIcon }[] = [
  { tool: 'pen', label: 'Pen', Icon: PencilIcon },
  { tool: 'box', label: 'Box', Icon: SquareIcon },
  { tool: 'arrow', label: 'Arrow', Icon: MoveUpRightIcon },
  { tool: 'text', label: 'Text', Icon: TypeIcon }
]

// Line widths and text follow the image size, so marks look the same on any image.
const unitOf = (width: number, height: number): number => Math.max(2, Math.max(width, height) / 400)

// perfect-freehand gives the outline of a smooth stroke; this turns it into an SVG path.
function penPath(points: Point[], unit: number): string {
  const outline = getStroke(points, { size: unit * 3, thinning: 0.4, smoothing: 0.6, streamline: 0.5 })
  if (!outline.length) return ''
  return outline.reduce((path, [x, y], i) => path + `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`, '') + 'Z'
}

// The arrow as one path: the line, then the two sides of its head.
function arrowPath([x1, y1]: Point, [x2, y2]: Point, unit: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = unit * 8
  const side = (turn: number): string => `${x2 - head * Math.cos(angle + turn)},${y2 - head * Math.sin(angle + turn)}`
  return `M${x1},${y1}L${x2},${y2}M${side(0.5)}L${x2},${y2}L${side(-0.5)}`
}

const boxOf = ([x1, y1]: Point, [x2, y2]: Point) => ({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) })

function ShapeView({ shape, unit }: { shape: Shape; unit: number }) {
  if (shape.kind === 'pen') return <path d={penPath(shape.points, unit)} fill={shape.color} />
  if (shape.kind === 'box') return <rect {...boxOf(shape.from, shape.to)} fill="none" stroke={shape.color} strokeWidth={unit * 1.5} rx={unit} />
  if (shape.kind === 'arrow')
    return (
      <path d={arrowPath(shape.from, shape.to, unit)} fill="none" stroke={shape.color} strokeWidth={unit * 1.5} strokeLinecap="round" strokeLinejoin="round" />
    )
  return (
    <text
      x={shape.at[0]}
      y={shape.at[1]}
      fill={shape.color}
      fontSize={unit * 12}
      fontFamily="IBM Plex Sans, sans-serif"
      fontWeight={600}
      dominantBaseline="hanging"
      stroke="#000"
      strokeWidth={unit * 1.5}
      paintOrder="stroke"
    >
      {shape.text}
    </text>
  )
}

// The same shapes painted at full size for the saved image.
function paint(context: CanvasRenderingContext2D, shape: Shape, unit: number): void {
  context.fillStyle = shape.color
  context.strokeStyle = shape.color
  context.lineWidth = unit * 1.5
  context.lineCap = 'round'
  context.lineJoin = 'round'
  if (shape.kind === 'pen') context.fill(new Path2D(penPath(shape.points, unit)))
  else if (shape.kind === 'arrow') context.stroke(new Path2D(arrowPath(shape.from, shape.to, unit)))
  else if (shape.kind === 'box') {
    const { x, y, width, height } = boxOf(shape.from, shape.to)
    context.beginPath()
    context.roundRect(x, y, width, height, unit)
    context.stroke()
  } else {
    context.font = `600 ${unit * 12}px "IBM Plex Sans", sans-serif`
    context.textBaseline = 'top'
    context.strokeStyle = '#000'
    context.strokeText(shape.text, shape.at[0], shape.at[1])
    context.fillText(shape.text, shape.at[0], shape.at[1])
  }
}

export function MarkupDialog({ url, name, onClose, onDone }: { url: string; name: string; onClose: () => void; onDone: (file: File) => void }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [shapes, setShapes] = useState<Shape[]>([])
  const [drawing, setDrawing] = useState<Shape | null>(null)
  const [typing, setTyping] = useState<{ at: Point; text: string } | null>(null)
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState(COLORS[0].value)
  const [error, setError] = useState('')
  const svg = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const loaded = new Image()
    loaded.onload = () => setImage(loaded)
    loaded.onerror = () => setError('This image could not be opened.')
    loaded.src = url
  }, [url])

  const unit = image ? unitOf(image.naturalWidth, image.naturalHeight) : 2

  // Screen position to image pixels.
  function pointOf(event: PointerEvent): Point {
    const box = svg.current!.getBoundingClientRect()
    return [((event.clientX - box.left) / box.width) * image!.naturalWidth, ((event.clientY - box.top) / box.height) * image!.naturalHeight]
  }

  function commitText(): void {
    if (typing?.text.trim()) setShapes((all) => [...all, { kind: 'text', color, at: typing.at, text: typing.text.trim() }])
    setTyping(null)
  }

  function down(event: PointerEvent<SVGSVGElement>): void {
    if (!image || event.button !== 0) return
    const point = pointOf(event)
    if (tool === 'text') {
      // Keeps the click from moving focus away from the new text box.
      event.preventDefault()
      commitText()
      setTyping({ at: point, text: '' })
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrawing(tool === 'pen' ? { kind: 'pen', color, points: [point] } : { kind: tool, color, from: point, to: point })
  }

  function move(event: PointerEvent<SVGSVGElement>): void {
    if (!drawing) return
    const point = pointOf(event)
    setDrawing(drawing.kind === 'pen' ? { ...drawing, points: [...drawing.points, point] } : drawing.kind === 'text' ? drawing : { ...drawing, to: point })
  }

  function up(): void {
    if (!drawing) return
    // A click without dragging leaves nothing.
    const moved =
      drawing.kind === 'pen'
        ? drawing.points.length > 1
        : drawing.kind === 'text' || Math.hypot(drawing.to[0] - drawing.from[0], drawing.to[1] - drawing.from[1]) > unit * 3
    if (moved) setShapes((all) => [...all, drawing])
    setDrawing(null)
  }

  async function done(): Promise<void> {
    if (!image) return
    const all = typing?.text.trim() ? [...shapes, { kind: 'text' as const, color, at: typing.at, text: typing.text.trim() }] : shapes
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')!
    await document.fonts.ready
    context.drawImage(image, 0, 0)
    for (const shape of all) paint(context, shape, unit)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) return setError('The image could not be saved.')
    onDone(new File([blob], `${name.replace(/\.[^.]+$/, '')}-marked.png`, { type: 'image/png' }))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-4xl"
        // Escape while typing drops the text instead of closing.
        onEscapeKeyDown={(event) => {
          if (typing) {
            event.preventDefault()
            setTyping(null)
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Mark up {name}</DialogTitle>
          <DialogDescription>Draw on the image to show the assistant what you mean.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-1">
          {TOOLS.map(({ tool: each, label, Icon }) => (
            <Tip label={label}>
              <Button
                key={each}
                type="button"
                size="icon-sm"
                variant={tool === each ? 'secondary' : 'ghost'}
                aria-label={label}
                aria-pressed={tool === each}

                onClick={() => (commitText(), setTool(each))}
              >
                <Icon />
              </Button>
            </Tip>
          ))}
          <span className="mx-1 h-5 w-px bg-border" />
          {COLORS.map(({ name: colorName, value }) => (
            <Tip label={colorName}>
              <button
                key={value}
                type="button"
                aria-label={colorName}
                aria-pressed={color === value}

                onClick={() => setColor(value)}
                className={cn('size-5 rounded-full border-2 border-transparent', color === value && 'border-foreground')}
                style={{ backgroundColor: value }}
              />
            </Tip>
          ))}
          <span className="mx-1 h-5 w-px bg-border" />
          <Tip label="Undo last mark">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Undo last mark"

              disabled={!shapes.length}
              onClick={() => setShapes((all) => all.slice(0, -1))}
            >
              <Undo2Icon />
            </Button>
          </Tip>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-muted/40">
          {image && (
            <div className="relative max-h-full max-w-full">
              <img src={url} alt="" className="block max-h-[60dvh] max-w-full select-none" draggable={false} />
              <svg
                ref={svg}
                viewBox={`0 0 ${image.naturalWidth} ${image.naturalHeight}`}
                className={cn('absolute inset-0 size-full touch-none', tool === 'text' ? 'cursor-text' : 'cursor-crosshair')}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
              >
                {shapes.map((shape, i) => (
                  <ShapeView key={i} shape={shape} unit={unit} />
                ))}
                {drawing && <ShapeView shape={drawing} unit={unit} />}
                {typing && (
                  <foreignObject x={typing.at[0]} y={typing.at[1]} width={image.naturalWidth - typing.at[0]} height={unit * 18}>
                    <input
                      ref={(input) => input?.focus()}
                      aria-label="Text to add"
                      value={typing.text}
                      onChange={(event) => setTyping({ ...typing, text: event.target.value })}
                      onPointerDown={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        event.stopPropagation()
                        if (event.key === 'Enter') commitText()
                      }}
                      className="w-full bg-transparent font-semibold outline-none placeholder:text-white/60"
                      placeholder="Type, then Enter"
                      style={{ color, fontSize: unit * 12, lineHeight: 1, WebkitTextStroke: `${unit * 0.4}px #000` }}
                    />
                  </foreignObject>
                )}
              </svg>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!image || (!shapes.length && !typing?.text.trim())} onClick={() => void done()}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
