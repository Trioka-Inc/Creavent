// Original music and sound effects for intro-v2.html, synthesized from scratch, so there is
// nothing to license. 12 seconds, 120 BPM, C major. Cue times must match intro-v2.html.
// Writes 16-bit stereo WAV.
import { writeFileSync } from "node:fs"

const SR = 44100
const SECONDS = 12
const N = SR * SECONDS
const TAU = Math.PI * 2

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12)

export function writeSoundtrack(file, { music = true } = {}) {
  // Seeded noise, so every render sounds the same.
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1

  const bus = () => [new Float32Array(N), new Float32Array(N)]
  const dry = bus()
  const send = bus() // to reverb

  // Adds a voice: fn(seconds since start) returns a sample.
  const voice = (at, length, fn, { gain = 1, pan = 0, wet = 0 } = {}) => {
    const l = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2
    const r = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2
    const from = Math.round(at * SR)
    for (let n = 0; n < length * SR && from + n < N; n++) {
      if (from + n < 0) continue
      const t = n / SR
      const s = fn(t) * Math.min(1, (length - t) / 0.01)
      dry[0][from + n] += s * l
      dry[1][from + n] += s * r
      send[0][from + n] += s * l * wet
      send[1][from + n] += s * r * wet
    }
  }

  // State variable filter, for shaping noise.
  const filter = (type, q = 0.7) => {
    let low = 0, band = 0
    return (x, cutoff) => {
      const f = 2 * Math.sin((Math.PI * Math.min(cutoff, SR / 6)) / SR)
      low += f * band
      const high = x - low - band / q
      band += f * high
      return type === "low" ? low : type === "high" ? high : band
    }
  }

  // Instruments.
  const pluck = (at, midi, o = {}) => voice(at, 0.9, (t) => {
    const f = hz(midi)
    return Math.min(1, t / 0.003) * (Math.sin(TAU * f * t) * Math.exp(-t / 0.2) + 0.28 * Math.sin(TAU * f * 3.99 * t) * Math.exp(-t / 0.04))
  }, { gain: 0.2, wet: 0.35, ...o })

  const bell = (at, midi, o = {}) => voice(at, 2.4, (t) => {
    const f = hz(midi)
    return Math.min(1, t / 0.004) * [[1, 1, 0.9], [2.0, 0.45, 0.6], [2.76, 0.25, 0.35], [5.4, 0.1, 0.15]]
      .reduce((sum, [ratio, level, decay]) => sum + level * Math.sin(TAU * f * ratio * t) * Math.exp(-t / decay), 0)
  }, { gain: 0.1, wet: 0.5, ...o })

  const kick = (at, gain = 0.5) => {
    let phase = 0
    voice(at, 0.34, (t) => {
      phase += (TAU * (46 + 90 * Math.exp(-t / 0.03))) / SR
      return Math.sin(phase) * Math.exp(-t / 0.13)
    }, { gain })
  }

  const clap = (at, gain = 0.2) => {
    const band = filter("band", 1.4)
    voice(at, 0.22, (t) => {
      const burst = t < 0.028 ? Math.exp(-(t % 0.009) / 0.003) : Math.exp(-(t - 0.028) / 0.055)
      return band(noise(), 1500) * burst
    }, { gain, wet: 0.35 })
  }

  const hat = (at, gain = 0.055, pan = 0.25) => {
    const high = filter("high")
    voice(at, 0.08, (t) => high(noise(), 7000) * Math.exp(-t / 0.018), { gain, pan })
  }

  const bass = (at, midi, length, gain = 0.17) => voice(at, length, (t) => {
    const f = hz(midi)
    const env = Math.min(1, t / 0.008) * Math.exp(-t / (length * 1.3))
    return Math.tanh(1.8 * (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t))) * env
  }, { gain })

  // Soft chord bed that ducks under each beat once the drums are in.
  const pad = (at, notes, length, gain = 0.034) => notes.forEach((midi, i) => {
    const f = hz(midi)
    voice(at, length + 0.25, (t) => {
      const env = Math.min(1, t / 0.18) * Math.min(1, Math.max(0, (length + 0.25 - t) / 0.4))
      const beat = (at + t) % 0.5
      const duck = at + t >= 2 && at + t < 10 ? 1 - 0.55 * Math.exp(-beat / 0.1) : 1
      return env * duck * (Math.sin(TAU * f * t) + Math.sin(TAU * f * 1.004 * t) + 0.18 * Math.sin(TAU * f * 2.001 * t))
    }, { gain, pan: (i % 2 ? 1 : -1) * 0.45, wet: 0.4 })
  })

  const whoosh = (at, length, gain = 0.2, rise = true) => {
    const band = filter("band", 1.1)
    voice(at, length, (t) => {
      const x = t / length
      const env = rise ? x * x * Math.min(1, (1 - x) / 0.12) : Math.sin(Math.PI * x)
      return band(noise(), 300 + 4200 * (rise ? x * x : x)) * env
    }, { gain, wet: 0.3 })
  }

  const boom = (at, gain = 0.6) => {
    let phase = 0
    voice(at, 0.9, (t) => {
      phase += (TAU * (38 + 45 * Math.exp(-t / 0.08))) / SR
      return Math.sin(phase) * Math.exp(-t / 0.28) + (t < 0.012 ? noise() * 0.35 * (1 - t / 0.012) : 0)
    }, { gain, wet: 0.15 })
  }

  const pop = (at, midi, pan) => {
    let phase = 0
    voice(at, 0.11, (t) => {
      phase += (TAU * hz(midi) * (1 + 1.1 * Math.min(1, t / 0.05))) / SR
      return Math.sin(phase) * Math.min(1, t / 0.002) * Math.exp(-t / 0.032)
    }, { gain: 0.17, pan, wet: 0.25 })
  }

  // ---- Sound effects, tied to what moves on screen ----
  // Each square lands one step up a pentatonic scale.
  ;[72, 74, 76, 79, 81, 84, 86, 88].forEach((midi, n) => pluck(0.25 + n * 0.125, midi, { pan: -0.5 + n / 7, gain: 0.19 }))
  whoosh(1.22, 0.28, 0.14)
  boom(1.5)
  bell(1.5, 84)
  bell(1.5, 91, { gain: 0.05 })
  whoosh(1.66, 0.34, 0.24)
  boom(2.0, 0.5)
  whoosh(2.78, 0.24, 0.12)
  ;[84, 83, 81, 79, 76, 79, 81, 84, 88].forEach((midi, n) => pluck(3.0 + n * 0.028, midi, { gain: 0.07, pan: -0.7 + n * 0.175 }))
  whoosh(3.74, 0.24, 0.14)
  ;[72, 76, 79, 81, 84, 86, 88, 91].forEach((midi, n) => pop(4.0 + n * 0.032, midi, (n % 2 ? 1 : -1) * 0.6))
  whoosh(4.66, 0.34, 0.22)
  ;[[72, 76, 79], [74, 77, 81], [76, 79, 84]].forEach((notes, line) =>
    notes.forEach((midi, n) => pluck(5 + line + n * 0.07, midi, { pan: (n - 1) * 0.5, gain: 0.17 })))
  whoosh(7.35, 0.65, 0.3)
  boom(8.0, 0.65)
  ;[72, 76, 79, 84].forEach((midi, n) => bell(8.0 + n * 0.045, midi, { gain: 0.075 }))
  pluck(8.45, 88, { gain: 0.12 })
  pluck(9.0, 91, { gain: 0.1 })
  pop(9.5, 84, 0)
  bell(10.0, 96, { gain: 0.085 })
  bell(10.0, 84, { gain: 0.06 })
  boom(10.0, 0.4)

  // ---- Music ----
  if (music) {
    pad(0, [60, 64, 67, 74], 2) // Cadd9
    pad(2, [57, 60, 64, 67], 2) // Am7
    pad(4, [53, 57, 60, 64], 2) // Fmaj7
    pad(6, [55, 59, 62, 64], 2) // G6
    pad(8, [60, 64, 67, 74], 3.7, 0.042) // home

    for (let t = 2; t < 10; t += 0.5) {
      kick(t)
      hat(t + 0.25, 0.075)
      hat(t + 0.125, 0.028, -0.3)
      hat(t + 0.375, 0.028, -0.3)
      if (Math.round(t * 2) % 2) clap(t)
    }
    // Snare roll into the last section.
    for (let n = 0; n < 8; n++) clap(7.5 + n * 0.0625, 0.04 + n * 0.018)

    // Bass: bouncing eighths, one root per bar.
    ;[[2, 33], [4, 29], [6, 31], [8, 36]].forEach(([bar, root]) => {
      ;[[0, 0], [0.375, 0], [0.75, 12], [1.0, 0], [1.375, 7], [1.75, 12]].forEach(([beat, up]) => bass(bar + beat, root + up, 0.24))
    })
    bass(10, 36, 1.6, 0.22)
    kick(10, 0.55)

    // Mallet hook, two bars of question and two of answer.
    const hook = [
      [2.0, 76], [2.375, 79], [2.75, 81], [3.25, 76], [3.625, 74],
      [4.0, 72], [4.375, 76], [4.75, 81], [5.5, 79], [5.75, 76],
      [6.5, 74], [6.75, 79], [7.25, 83], [7.5, 86],
      [8.0, 84], [8.375, 79], [8.75, 81], [9.25, 84], [9.625, 86], [10.0, 88],
    ]
    hook.forEach(([t, midi]) => {
      pluck(t, midi, { gain: 0.15, pan: 0.15 })
      pluck(t + 0.1875, midi, { gain: 0.045, pan: -0.55 }) // echo
    })
  }

  // ---- Reverb: four combs and two all-passes per side ----
  const wet = [0, 1].map((side) => {
    const out = new Float32Array(N)
    for (const delay of [1557, 1617, 1491, 1422]) {
      const buf = new Float32Array(delay + side * 23)
      let damp = 0
      for (let n = 0, i = 0; n < N; n++, i = (i + 1) % buf.length) {
        const y = buf[i]
        damp = y * 0.65 + damp * 0.35
        buf[i] = send[side][n] + damp * 0.8
        out[n] += y * 0.25
      }
    }
    for (const delay of [225, 556]) {
      const buf = new Float32Array(delay + side * 11)
      for (let n = 0, i = 0; n < N; n++, i = (i + 1) % buf.length) {
        const y = buf[i]
        buf[i] = out[n] + y * 0.5
        out[n] = y - out[n]
      }
    }
    return out
  })

  // ---- Master: remove rumble, soft clip, set the peak, fade the tail ----
  const mixed = [0, 1].map((side) => {
    const high = filter("high")
    return Float32Array.from(dry[side], (x, n) => high(x + wet[side][n] * 0.55, 28))
  })
  const peak = (channels) => channels.reduce((max, c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), max), 0)
  const drive = 1.35 / peak(mixed)
  const clipped = mixed.map((c) => c.map((x, n) => Math.tanh(x * drive) * Math.min(1, (SECONDS - n / SR) / 0.7)))
  const level = 10 ** (-2.7 / 20) / peak(clipped)

  const data = Buffer.alloc(44 + N * 4)
  data.write("RIFF", 0)
  data.writeUInt32LE(36 + N * 4, 4)
  data.write("WAVEfmt ", 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(2, 22)
  data.writeUInt32LE(SR, 24)
  data.writeUInt32LE(SR * 4, 28)
  data.writeUInt16LE(4, 32)
  data.writeUInt16LE(16, 34)
  data.write("data", 36)
  data.writeUInt32LE(N * 4, 40)
  for (let n = 0; n < N; n++) {
    for (let side = 0; side < 2; side++) data.writeInt16LE(Math.round(clipped[side][n] * level * 32767), 44 + n * 4 + side * 2)
  }
  writeFileSync(file, data)
}
