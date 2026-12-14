const formats = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' }
export const pathOf = (a) => a.pair_id + '/' + a.id + '.' + a.ext
export const clock = (seconds) =>
  Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')

export async function inspect(file, used) {
  const ext = file.name.split('.').pop().toLowerCase()
  if (!Object.hasOwn(formats, ext))
    throw Error('MP3・WAV・M4A に変換してください。AAC・FLAC・AIFF の単体ファイルは保存対象外です。')
  if (!file.size || file.size > 50000000 || used + file.size > 1e9)
    throw Error('容量を確認してください。1ファイル最大50 MB、合計1 GBです。')
  const audio = new Audio()
  audio.preload = 'metadata'
  const url = URL.createObjectURL(file)
  try {
    await new Promise((resolve, reject) => {
      audio.onloadedmetadata = resolve
      audio.onerror = () => reject(Error('端末で再生できません。MP3 に変換してください。'))
      audio.src = url
    })
    const duration = audio.duration
    if (!Number.isFinite(duration) || duration <= 0) throw Error('再生時間が不明です。')
    const peaks = await waveform(file, duration, ext)
    return { duration, ext, bytes: file.size, peaks }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function waveform(file, duration, ext) {
  const peaks = new Float32Array(512)
  function collect(buffer, start) {
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel)
      for (let i = 0; i < data.length; i++) {
        const bin = Math.floor(((start + i / buffer.sampleRate) * peaks.length) / duration)
        if (bin >= 0 && bin < peaks.length) peaks[bin] = Math.max(peaks[bin], Math.abs(data[i]))
      }
    }
  }
  const { Input, BlobSource, AudioBufferSink, MP3, WAVE, MP4 } = await import('mediabunny')
  const input = new Input({
    source: new BlobSource(file),
    formats: [{ mp3: MP3, wav: WAVE, m4a: MP4 }[ext]],
  })
  try {
    if (!(await input.getFormat())) throw Error()
    const track = await input.getPrimaryAudioTrack()
    if (!track) throw Error()
    try {
      let found = false
      for await (const chunk of new AudioBufferSink(track).buffers()) {
        collect(chunk.buffer, chunk.timestamp)
        found = true
      }
      if (!found) throw Error()
    } catch {
      if (duration > 480 || file.size > 20000000) return null
      try {
        const context = new OfflineAudioContext(1, 1, 8000)
        collect(await context.decodeAudioData(await file.arrayBuffer()), 0)
      } catch {
        return null
      }
    }
    return Array.from(peaks, (x) => Number(x.toFixed(4)))
  } catch {
    throw Error('音源の実際の形式と拡張子を確認してください。')
  } finally {
    input.dispose()
  }
}

export async function upload(db, track, file, progress, signal) {
  const {
    data: { session },
  } = await db.auth.getSession()
  if (!session || signal.aborted) throw Error('セッションを確認してください。')
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', db.supabaseUrl + '/storage/v1/object/lab-audio/' + pathOf(track))
    xhr.setRequestHeader('Authorization', 'Bearer ' + session.access_token)
    xhr.setRequestHeader('apikey', db.supabaseKey)
    xhr.setRequestHeader('Content-Type', formats[track.ext])
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress.value = e.loaded / e.total
    }
    xhr.onerror = xhr.onabort = () => reject(Error('音源を送信できませんでした。'))
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : xhr.onerror())
    signal.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(file)
  })
}

export function draw(canvas, track, current, markers) {
  const ctx = canvas.getContext('2d')
  const { width: w, height: h } = canvas
  ctx.clearRect(0, 0, w, h)
  const x = (t) => (w * t) / track.duration
  const accent = getComputedStyle(canvas).getPropertyValue('--led')
  const peaks = track.peaks || []
  const scale = (0.42 * h) / Math.max(0.01, ...peaks)
  peaks.forEach((v, i) => {
    const left = (i * w) / peaks.length
    ctx.fillStyle = left <= x(current) ? accent : '#707886'
    ctx.fillRect(left, h / 2 - v * scale, (w / peaks.length) * 0.78, Math.max(1, v * 2 * scale))
  })
  ctx.fillStyle = '#f2c572'
  for (const m of markers) {
    const left = x(m.at_ms / 1000)
    ctx.fillRect(left, 0, 3, h)
    ctx.fillRect(left, 0, 14, 14)
  }
  ctx.fillStyle = 'white'
  ctx.fillRect(x(current), 0, 4, h)
}
