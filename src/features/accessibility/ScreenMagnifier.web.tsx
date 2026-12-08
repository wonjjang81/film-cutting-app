import type React from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Point = { x: number; y: number }
export function lensPosition(point: Point, size: number, width: number, height: number): Point {
  const r = size / 2 + 4
  return { x: Math.max(r, Math.min(width - r, point.x)), y: Math.max(r, Math.min(height - r, point.y)) }
}

/**
 * 원형 돋보기 (건설매니저와 같은 방식).
 * 화면을 찍거나 저장하지 않고, 현재 화면의 복사본을 원 안에서 확대해 보여 줍니다. 복사본은 눌리지 않습니다.
 */
export function ScreenMagnifier() {
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState(2)
  const [point, setPoint] = useState<Point>(() => typeof window === 'undefined' ? { x: 0, y: 0 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 })
  const [size, setSize] = useState(200)
  const lens = useRef<HTMLDivElement>(null), replica = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null)
  const refresh = useRef<() => void>(() => {})
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!open) return
    const resize = () => {
      const diameter = Math.min(200, Math.max(80, Math.min(window.innerWidth - 16, window.innerHeight - 100)))
      setSize(diameter); setPoint(p => lensPosition(p, diameter, window.innerWidth, window.innerHeight))
    }
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    resize(); window.addEventListener('resize', resize); window.addEventListener('keydown', close)
    return () => { window.removeEventListener('resize', resize); window.removeEventListener('keydown', close); drag.current = null }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !replica.current) return
    const host = replica.current, source = document.getElementById('root')
    if (!source) { setUnavailable(true); return }
    setUnavailable(false)
    let frame: number | null = null
    const update = () => {
      frame = null
      const clone = source.cloneNode(true) as HTMLElement
      const originals = [source, ...Array.from(source.querySelectorAll('*'))]
      const copies = [clone, ...Array.from(clone.querySelectorAll('*'))]
      copies.forEach((copy, i) => {
        const original = originals[i]
        for (const name of ['id', 'autofocus', 'name', 'for']) copy.removeAttribute(name)
        if (copy instanceof HTMLInputElement && original instanceof HTMLInputElement) {
          copy.value = original.type === 'password' ? '' : original.value; copy.checked = original.checked
          if (original.type === 'password') copy.removeAttribute('value')
        } else if (copy instanceof HTMLTextAreaElement && original instanceof HTMLTextAreaElement) copy.value = original.value
        else if (copy instanceof HTMLSelectElement && original instanceof HTMLSelectElement) copy.selectedIndex = original.selectedIndex
        else if (copy instanceof HTMLCanvasElement && original instanceof HTMLCanvasElement) {
          try { copy.getContext('2d')?.drawImage(original, 0, 0) } catch { /* Unsupported chart. */ }
        }
        Array.from(copy.attributes).filter(a => a.name.startsWith('on')).forEach(a => copy.removeAttribute(a.name))
      })
      clone.querySelectorAll('script,iframe,object,embed,audio,video').forEach(node => node.remove())
      clone.setAttribute('aria-hidden', 'true'); clone.setAttribute('inert', '')
      const rect = source.getBoundingClientRect()
      clone.style.width = `${rect.width || window.innerWidth}px`; clone.style.height = `${rect.height || window.innerHeight}px`
      clone.style.pointerEvents = 'none'
      // #root 전용 배치(플렉스)는 id를 지운 복사본에 적용되지 않으므로 그대로 옮겨 줍니다.
      const rootStyle = getComputedStyle(source)
      clone.style.display = rootStyle.display; clone.style.flexDirection = rootStyle.flexDirection
      clone.style.background = getComputedStyle(document.body).backgroundColor
      host.replaceChildren(clone)
      copies.forEach((copy, i) => { const original = originals[i]; if (!original) return; copy.scrollTop = original.scrollTop; copy.scrollLeft = original.scrollLeft })
      refresh.current()
    }
    const schedule = (event?: Event) => {
      if (event?.target instanceof Node && lens.current?.contains(event.target)) return
      if (frame === null) frame = requestAnimationFrame(update)
    }
    const observer = new MutationObserver(() => schedule())
    observer.observe(source, { subtree: true, childList: true, characterData: true, attributes: true })
    window.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule)
    source.addEventListener('input', schedule); source.addEventListener('change', schedule)
    update()
    return () => {
      observer.disconnect(); if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule)
      source.removeEventListener('input', schedule); source.removeEventListener('change', schedule); host.replaceChildren()
    }
  }, [open])
  useLayoutEffect(() => {
    refresh.current = () => {
      const rect = document.getElementById('root')?.getBoundingClientRect()
      if (replica.current) replica.current.style.transform = `translate(${size / 2 - 4 - (point.x - (rect?.left ?? 0)) * zoom}px, ${size / 2 - 4 - (point.y - (rect?.top ?? 0)) * zoom}px) scale(${zoom})`
    }
    refresh.current()
  }, [point, zoom, size, open])
  const move = (p: Point) => setPoint(lensPosition(p, size, window.innerWidth, window.innerHeight))
  return <>
    <button type="button" onClick={() => setOpen(v => !v)} aria-pressed={open} aria-label="원형 돋보기" title={open ? '돋보기 끄기' : '돋보기 켜기'}
      style={{ position: 'fixed', right: 12, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)', zIndex: 9999, width: 44, height: 44, borderRadius: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 4px 14px rgba(15,23,42,.22)', border: open ? '1px solid #6d28d9' : '1px solid #e2e8f0', background: open ? '#6d28d9' : '#ffffff', color: open ? '#ffffff' : '#6d28d9' }}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    </button>
    {open && typeof document !== 'undefined' && createPortal(<>
      <div style={toolbarStyle} role="group" aria-label="원형 돋보기 설정">
        <span>원 안을 드래그</span><button type="button" aria-label="돋보기 배율 변경" onClick={() => setZoom(v => v === 2 ? 3 : 2)} style={toolButtonStyle}>{zoom}배</button>
        <button type="button" aria-label="원형 돋보기 닫기" onClick={() => setOpen(false)} style={toolButtonStyle}>닫기</button>
      </div>
      <div ref={lens} tabIndex={0} role="region" aria-label="드래그 가능한 원형 돋보기" aria-description="드래그 또는 방향키로 이동. Escape 키로 닫기."
        style={{ position: 'fixed', zIndex: 10000, overflow: 'hidden', borderRadius: '50%', border: '4px solid #6d28d9', background: '#ffffff', boxShadow: '0 20px 40px rgba(15,23,42,.3)', width: size, height: size, left: point.x - size / 2, top: point.y - size / 2, touchAction: 'none', userSelect: 'none', cursor: 'move', boxSizing: 'border-box' }}
        onClick={e => { e.preventDefault(); e.stopPropagation() }}
        onPointerDown={e => { if (drag.current) return; e.preventDefault(); e.stopPropagation(); drag.current = { id: e.pointerId, dx: e.clientX - point.x, dy: e.clientY - point.y }; e.currentTarget.setPointerCapture?.(e.pointerId) }}
        onPointerMove={e => { if (!drag.current || e.pointerId !== drag.current.id) return; e.preventDefault(); e.stopPropagation(); move({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }) }}
        onPointerUp={e => { if (drag.current?.id === e.pointerId) drag.current = null }} onPointerCancel={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }}
        onKeyDown={e => {
          const delta: Record<string, Point> = { ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 }, ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 } }
          const step = delta[e.key]; if (step) { e.preventDefault(); e.stopPropagation(); move({ x: point.x + step.x, y: point.y + step.y }) }
        }}>
        <div ref={replica} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', pointerEvents: 'none' }} />
        {unavailable && <p style={{ padding: 32, textAlign: 'center', fontSize: 14 }}>화면을 불러온 후 다시 켜주세요.</p>}
      </div>
    </>, document.body)}
  </>
}

const toolbarStyle: React.CSSProperties = { position: 'fixed', left: 8, right: 8, bottom: 12, zIndex: 10001, margin: '0 auto', width: 'fit-content', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, border: '1px solid #e2e8f0', background: '#ffffff', padding: 8, fontSize: 14, color: '#1e293b', boxShadow: '0 10px 25px rgba(15,23,42,.2)' }
const toolButtonStyle: React.CSSProperties = { minHeight: 44, minWidth: 44, borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', padding: '0 12px', cursor: 'pointer' }
