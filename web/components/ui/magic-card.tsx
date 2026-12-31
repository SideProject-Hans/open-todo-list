import React, { useCallback, useEffect, useRef } from "react"
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react"

import { cn } from "@/lib/utils"

interface MagicCardProps extends Omit<HTMLMotionProps<"div">, "children"> {
  /** The content to be rendered inside the card. */
  children?: React.ReactNode
  /** Additional CSS classes to apply to the card. */
  className?: string
  /** Size of the gradient effect. */
  gradientSize?: number
  /** Start color of the gradient border. */
  gradientFrom?: string
  /** End color of the gradient border. */
  gradientTo?: string
}

/**
 * @param props.onPointerMove - Called when the pointer moves across the card.
 * @param props.onPointerEnter - Called when the pointer enters the card.
 * @param props.onPointerLeave - Called when the pointer leaves the card.
 */
export function MagicCard(props: MagicCardProps) {
  const {
    children,
    className,
    gradientSize = 200,
    gradientFrom = "#9E7AFF",
    gradientTo = "#FE8BBB",
    onPointerMove,
    onPointerEnter,
    onPointerLeave,
    ...rest
  } = props

  const prefersReducedMotion = useReducedMotion()

  const mouseX = useMotionValue(-gradientSize)
  const mouseY = useMotionValue(-gradientSize)

  const borderBackground = useMotionTemplate`
    radial-gradient(${gradientSize}px circle at ${mouseX}px ${mouseY}px,
      ${gradientFrom},
      ${gradientTo},
      transparent 100%
    )
  `

  const gradientSizeRef = useRef(gradientSize)
  const prefersReducedMotionRef = useRef(prefersReducedMotion)
  const detachGlobalListenersRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    gradientSizeRef.current = gradientSize
  }, [gradientSize])

  useEffect(() => {
    prefersReducedMotionRef.current = prefersReducedMotion
  }, [prefersReducedMotion])

  const detachGlobalListeners = useCallback(() => {
    detachGlobalListenersRef.current?.()
    detachGlobalListenersRef.current = null
  }, [])

  const reset = useCallback(() => {
    detachGlobalListeners()
    const off = -gradientSizeRef.current
    mouseX.set(off)
    mouseY.set(off)
  }, [detachGlobalListeners, mouseX, mouseY])

  const attachGlobalListeners = useCallback(() => {
    if (detachGlobalListenersRef.current) return

    const handleGlobalPointerOut = (e: PointerEvent) => {
      if (!e.relatedTarget) reset()
    }
    const handleBlur = () => reset()
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") reset()
    }

    window.addEventListener("pointerout", handleGlobalPointerOut)
    window.addEventListener("blur", handleBlur)
    document.addEventListener("visibilitychange", handleVisibility)

    detachGlobalListenersRef.current = () => {
      window.removeEventListener("pointerout", handleGlobalPointerOut)
      window.removeEventListener("blur", handleBlur)
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [reset])

  const updatePointerPosition = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect()
      mouseX.set(e.clientX - rect.left)
      mouseY.set(e.clientY - rect.top)
    },
    [mouseX, mouseY]
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerMove?.(e)
      if (prefersReducedMotionRef.current) return
      updatePointerPosition(e)
    },
    [onPointerMove, updatePointerPosition]
  )

  const handlePointerEnter = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerEnter?.(e)
      if (prefersReducedMotionRef.current) return
      updatePointerPosition(e)
      attachGlobalListeners()
    },
    [attachGlobalListeners, onPointerEnter, updatePointerPosition]
  )

  const handlePointerLeave = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerLeave?.(e)
      reset()
    },
    [onPointerLeave, reset]
  )

  useEffect(() => {
    reset()
    return detachGlobalListeners
  }, [detachGlobalListeners, prefersReducedMotion, reset])

  return (
    <motion.div
      {...rest}
      className={cn("relative isolate", className)}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerEnter={handlePointerEnter}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] p-px"
        style={{
          background: borderBackground,
          mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
        }}
      />
      <div className="relative">{children}</div>
    </motion.div>
  )
}
