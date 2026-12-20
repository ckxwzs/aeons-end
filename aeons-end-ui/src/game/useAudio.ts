import { ref } from 'vue'

const storageKey = 'aeonsEnd.audioPreferences.v1'
const muted = ref(false)
const volume = ref(35)
const unavailable = ref(typeof AudioContext === 'undefined')
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
  muted.value = saved?.muted === true
  if (Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= 100) volume.value = saved.volume
} catch {
  // Audio is optional even when storage is blocked.
}

// Frequencies in Hz. Short envelopes leave room for consecutive card effects.
const cues = {
  draw: [510, 640], play: [380], discard: [290, 210], buy: [660, 880], destroy: [180, 88],
  cast: [440, 660, 990], damage: [120, 74], heal: [523, 659, 784], defeated: [220, 146, 73],
  aether: [988], charge: [494, 740], focus: [330, 440], open: [330, 494, 660],
  reveal: [196, 147], power: [247, 185, 123], strike: [98, 196, 98],
  player: [392, 523], nemesis: [165, 110], victory: [392, 494, 587, 784], defeat: [294, 247, 196, 147],
  preview: [440, 554, 659],
} as const
export type Sound = keyof typeof cues
let context: AudioContext | undefined
let master: GainNode | undefined
const active = new Set<OscillatorNode>()
const lastPlayed = new Map<Sound, number>()

export function silenceAudio() {
  for (const oscillator of active) oscillator.stop()
  active.clear()
  lastPlayed.clear()
}

function savePreferences() {
  if (muted.value || !volume.value) silenceAudio()
  if (master) master.gain.value = muted.value ? 0 : volume.value / 100
  try {
    localStorage.setItem(storageKey, JSON.stringify({ muted: muted.value, volume: volume.value }))
  } catch {
    // Keep the in-memory preference for this session.
  }
}

// Called synchronously from a user gesture, never from a timer or a save restore.
export function unlockAudio() {
  if (unavailable.value || muted.value || !volume.value) return
  try {
    if (!context) {
      context = new AudioContext()
      master = context.createGain()
      master.gain.value = volume.value / 100
      master.connect(context.destination)
    }
    if (context.state === 'suspended') void context.resume().catch(() => { unavailable.value = true })
  } catch {
    unavailable.value = true
  }
}

export function playSound(sound: Sound) {
  if (!context || !master || unavailable.value || muted.value || !volume.value || document.hidden) return
  if (sound === 'victory' || sound === 'defeat') silenceAudio()
  const now = context.currentTime
  if (now - (lastPlayed.get(sound) ?? -1) < 0.08 || active.size >= 12) return
  lastPlayed.set(sound, now)
  const duration = sound === 'victory' || sound === 'defeat' ? 0.24 : 0.105
  try {
    for (const [index, frequency] of cues[sound].entries()) {
      const start = now + index * duration * 0.65
      const oscillator = context.createOscillator()
      const envelope = context.createGain()
      oscillator.type = frequency < 300 ? 'triangle' : 'sine'
      oscillator.frequency.value = frequency
      envelope.gain.setValueAtTime(0, start)
      envelope.gain.linearRampToValueAtTime(0.15, start + 0.005)
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      oscillator.connect(envelope).connect(master)
      oscillator.onended = () => {
        active.delete(oscillator)
        oscillator.disconnect()
        envelope.disconnect()
      }
      oscillator.start(start)
      active.add(oscillator)
      oscillator.stop(start + duration)
    }
  } catch {
    unavailable.value = true
  }
}

export function useAudio() {
  return {
    muted, volume, unavailable,
    setMuted(value: boolean) {
      muted.value = value
      savePreferences()
    },
    setVolume(value: number) {
      if (!Number.isFinite(value)) return
      volume.value = Math.max(0, Math.min(100, Math.round(value)))
      savePreferences()
    },
    preview() {
      unlockAudio()
      playSound('preview')
    },
  }
}
