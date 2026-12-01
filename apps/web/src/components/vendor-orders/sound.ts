"use client"

import * as React from "react"

// Order sounds, made with the Web Audio API, no audio file (03 §8.1).
// Browsers play sound only after a tap, so one AudioContext is created on a
// tap (Turn on sound, or Place order) and kept for the app session: moves
// between pages are client-side, so one tap lasts until a reload.
// To verify on real phones: the iPhone silent switch is expected to mute it.
let ctx: AudioContext | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function soundOn() {
  return ctx?.state === "running"
}

export async function turnOnSound() {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return false
  if (!ctx) {
    ctx = new Ctor()
    ctx.onstatechange = emit
  }
  // A phone can suspend it after a call or a lock; resume() asks again.
  await ctx.resume().catch(() => undefined)
  emit()
  return soundOn()
}

// After a call or a lock, on the next visible moment or tap.
export function resumeSound() {
  if (ctx && ctx.state !== "running") void ctx.resume().catch(() => undefined)
}

export function useSoundOn() {
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    soundOn,
    () => false
  )
}

// New order: three rising tones over about 1.5 seconds, loud for a busy
// market. Accepted (the consumer's page): two rising tones. Paid (the
// vendor's): one tone, so nothing reads as a new order (02 P6).
const tunes = { new: [660, 880, 1175], accepted: [660, 990], paid: [990] } as const

export function playChime(kind: keyof typeof tunes) {
  if (!ctx || ctx.state !== "running") return
  const audio = ctx
  tunes[kind].forEach((frequency, i) => {
    const at = audio.currentTime + i * 0.5
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = "triangle"
    osc.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.9, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45)
    osc.connect(gain).connect(audio.destination)
    osc.start(at)
    osc.stop(at + 0.5)
  })
}
