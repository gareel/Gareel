import { useEffect, useRef, type RefObject } from 'react'

// 400 loose particles drift around; the rest form the shape, enough to keep it as dense at its larger size.
const loose = 400
const count = loose + 6400
// Kept across mounts: a new chat shows the same particles at the same moment, so switching chats does not restart the animation.
const seeds = Float32Array.from({ length: count * 3 }, Math.random)
const shared = { phase: 0 }

// One canvas for the folded ring and its surrounding dust. Contiguous brightness
// groups keep drawing cheap, and a fixed particle budget bounds work on big screens.
export function ParticleField({ exit }: { exit: RefObject<(() => void) | null> }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    const area = canvas.parentElement!
    const input = area.querySelector('textarea')!
    const heading = area.querySelector('h1')!
    const root = document.documentElement
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const ctx = canvas.getContext('2d')!
    const offset = new Float32Array(count * 2)

    let width = 0,
      height = 0,
      left = 0,
      top = 0,
      center = 0,
      radius = 0,
      grain = 1
    let pointerX = -200,
      pointerY = -200,
      typing = 0,
      phase = shared.phase
    // Visible until the observer says otherwise, so a new chat draws in its first frame instead of showing a blank one.
    let visible = true,
      frame = 0,
      last = 0,
      color = ''

    function draw(c: CanvasRenderingContext2D, dt: number, progress = 0, target = 0) {
      typing += (Number(input.textLength > 0) - typing) * (1 - Math.exp(-5 * dt))
      phase += dt * (0.15 + typing * 0.09)
      shared.phase = phase
      const size = radius * (1 + 0.045 * Math.sin(phase * 5) - 0.1 * typing)
      const ease = 1 - Math.exp(-7 * dt)
      c.clearRect(0, 0, width, height)
      c.fillStyle = color
      for (let i = 0; i < count; i++) {
        const drifting = i < loose
        if (i % 200 === 0) c.globalAlpha = (drifting ? 0.09 + i / 4000 : 0.36 + (0.29 * (i - loose)) / (count - loose)) * (1 - progress)
        const a = seeds[3 * i],
          b = seeds[3 * i + 1],
          depth = seeds[3 * i + 2]
        let x: number, y: number
        if (drifting) {
          x = a * width + 15 * Math.sin(phase + b * 12)
          y = ((b + phase * (0.02 + depth * 0.04)) % 1) * height
        } else {
          const angle = a * 2 * Math.PI + phase * (0.7 + depth * 0.6)
          const fold = b * 2 * Math.PI + phase
          const r = 1 + (0.23 + 0.11 * Math.sin(3 * angle)) * Math.cos(fold) + 0.13 * (depth - 0.5)
          const u = r * Math.cos(angle)
          const v = 0.72 * r * Math.sin(angle) + 0.2 * (Math.sin(fold) + Math.sin(2 * angle + 0.8))
          x = width / 2 + size * (0.96 * u + 0.27 * v)
          y = center + size * (0.96 * v - 0.27 * u)
        }
        const dx = x - pointerX,
          dy = y - pointerY
        if (Math.abs(dx) < 80 || offset[2 * i] || offset[2 * i + 1]) {
          const push = 0.65 * Math.max(0, 1 - (dx * dx + dy * dy) / 6400)
          offset[2 * i] += (dx * push - offset[2 * i]) * ease
          offset[2 * i + 1] += (dy * push - offset[2 * i + 1]) * ease
          x += offset[2 * i]
          y += offset[2 * i + 1]
        }
        if (progress) {
          const t = Math.max(0, (progress - 0.3 * depth) / (1 - 0.3 * depth))
          x += (width / 2 - x) * t
          y += (target - y) * t * t
        }
        const dot = drifting ? 1 + depth : (1.25 + 0.65 * depth) * grain
        c.fillRect(x, y, dot, dot)
      }
    }

    function tick(now: number) {
      // Every screen refresh: at this size, fewer draws show as stutter. A draw takes about 1.5 ms.
      draw(ctx, Math.min(0.05, (now - last) / 1000))
      last = now
      frame = requestAnimationFrame(tick)
    }
    function refresh() {
      cancelAnimationFrame(frame)
      if (!visible || document.hidden || !width || !height) return
      color = getComputedStyle(root).getPropertyValue('--primary').trim()
      last = performance.now() - 16
      // Draw now, before the browser paints: called from the resize observer on mount, so the canvas is never shown empty.
      draw(ctx, 0)
      if (!reduced.matches) frame = requestAnimationFrame(tick)
    }
    const resize = new ResizeObserver(() => {
      const box = canvas.getBoundingClientRect()
      width = box.width
      height = box.height
      left = box.left
      top = box.top
      const gap = heading.getBoundingClientRect().top - top
      // Grows with the window, up to a size that still fits a large screen.
      radius = Math.max(0, Math.min(176, width * 0.21, gap * 0.2))
      // Bigger dots on a bigger shape keep it as dense, without drawing more particles.
      grain = Math.max(1, radius / 128)
      // Just below the middle of the space above the heading.
      center = gap * 0.56
      const scale = Math.min(devicePixelRatio, 2)
      if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale)
      if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      refresh()
    })
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      refresh()
    })
    const theme = new MutationObserver(refresh)
    function move(e: PointerEvent) {
      pointerX = e.clientX - left
      pointerY = e.clientY - top
    }
    function leave() {
      pointerX = pointerY = -200
    }
    resize.observe(canvas)
    resize.observe(input)
    intersection.observe(canvas)
    theme.observe(root, { attributes: true, attributeFilter: ['class', 'data-accent'] })
    area.addEventListener('pointermove', move)
    area.addEventListener('pointerleave', leave)
    document.addEventListener('visibilitychange', refresh)
    reduced.addEventListener('change', refresh)

    // React removes the original immediately. Reuse its particle state for a bounded exit.
    exit.current = () => {
      if (!visible || document.hidden || reduced.matches || !height) return
      const box = input.getBoundingClientRect()
      const target = box.top + box.height / 2 - top
      const layer = canvas.cloneNode() as HTMLCanvasElement
      layer.className = 'pointer-events-none fixed'
      Object.assign(layer.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' })
      const out = layer.getContext('2d')!
      out.setTransform(ctx.getTransform())
      document.body.append(layer)
      const start = performance.now()
      function finish() {
        cancelAnimationFrame(id)
        layer.remove()
        document.removeEventListener('visibilitychange', finish)
        reduced.removeEventListener('change', finish)
      }
      function stream(now: number) {
        const progress = (now - start) / 400
        if (progress >= 1) return finish()
        draw(out, 0, Math.max(0, progress), target)
        id = requestAnimationFrame(stream)
      }
      let id = requestAnimationFrame(stream)
      document.addEventListener('visibilitychange', finish)
      reduced.addEventListener('change', finish)
    }
    return () => {
      exit.current = null
      cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
      theme.disconnect()
      area.removeEventListener('pointermove', move)
      area.removeEventListener('pointerleave', leave)
      document.removeEventListener('visibilitychange', refresh)
      reduced.removeEventListener('change', refresh)
    }
  }, [exit])

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 size-full [@media(max-height:480px)]:hidden" />
}
