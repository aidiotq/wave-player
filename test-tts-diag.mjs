// Diagnostic test for Edge TTS using the compiled output
// Run with: node test-tts-diag.mjs
// This avoids tsx interactive prompt

import { createRequire } from 'module'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import https from 'https'
import WebSocket from 'ws'
import crypto from 'crypto'

const __dirname = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

// Load the dist/SecMsGec.js to generate the token the same way msedge-tts does
const { hashSecMsGecV2 } = require('./node_modules/msedge-tts/dist/SecMsGec.js')

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
const WSS_URL = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1'
const EDGE_CHROMIUM_VERSION = '131.0.2903.112'

async function generateSecMsGec() {
  const ticks = Math.floor(Date.now() / 1000) + 11644473600
  const rounded = ticks - (ticks % 300)
  const windowsTicks = rounded * 10000000
  return hashSecMsGecV2(`${windowsTicks}${TRUSTED_CLIENT_TOKEN}`)
}

function generateUUID() {
  return 'xxxxxxxx-xxxx-xxxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0
    const v = c === 'x' ? r : (r & 0x3 | 0x8)
    return v.toString(16)
  })
}

async function testEdgeTTS() {
  console.log('\n=== Edge TTS Diagnostic Test ===\n')

  const secMsGec = await generateSecMsGec()
  const reqId = generateUUID()
  const muid = crypto.randomBytes(16).toString('hex').toUpperCase()
  
  const url = `${WSS_URL}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=1-${EDGE_CHROMIUM_VERSION}&ConnectionId=${reqId}`
  
  console.log(`Sec-MS-GEC: ${secMsGec.slice(0, 20)}...`)
  console.log(`ConnectionId: ${reqId}`)
  console.log(`URL: ${url.slice(0, 100)}...`)
  console.log(`MUID: ${muid}`)
  console.log('\nConnecting to WebSocket...')

  const agent = new https.Agent({ family: 4, keepAlive: false })
  
  const ws = new WebSocket(url, {
    agent,
    headers: {
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${EDGE_CHROMIUM_VERSION} Safari/537.36 Edg/${EDGE_CHROMIUM_VERSION}`,
      'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'Cookie': `muid=${muid}`
    }
  })
  
  ws.binaryType = 'arraybuffer'
  
  const audioChunks = []
  let resolveAudio, rejectAudio
  const audioPromise = new Promise((resolve, reject) => {
    resolveAudio = resolve
    rejectAudio = reject
  })
  
  const timeout = setTimeout(() => {
    console.error('✗ TEST TIMED OUT after 15 seconds')
    ws.close()
    rejectAudio(new Error('timeout'))
  }, 15000)
  
  ws.onopen = () => {
    console.log('✓ WebSocket connected!')
    
    // Send speech config
    const speechConfig = `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`
    ws.send(speechConfig)
    console.log('→ Sent speech.config')
    
    // Send SSML
    const synthReqId = crypto.randomBytes(16).toString('hex')
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU"><voice name="Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)"><prosody pitch="+0Hz" rate="+5%" volume="+0%">Привет, проверка голоса Волны.</prosody></voice></speak>`
    const ssmlMessage = `X-RequestId:${synthReqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssml}`
    ws.send(ssmlMessage)
    console.log(`→ Sent SSML (reqId=${synthReqId.slice(0, 8)}...)`)
  }
  
  ws.onmessage = (event) => {
    if (event.data instanceof ArrayBuffer) {
      const buf = Buffer.from(event.data)
      const str = buf.toString()
      if (str.includes('Path:audio')) {
        const audioStartIdx = buf.indexOf('Path:audio\r\n') + 'Path:audio\r\n'.length
        const audioBuf = buf.subarray(audioStartIdx)
        audioChunks.push(audioBuf)
        process.stdout.write(`  → Audio chunk: ${audioBuf.length} bytes (total: ${audioChunks.reduce((s, b) => s + b.length, 0)})\n`)
      }
    } else {
      const msg = String(event.data)
      if (msg.includes('Path:turn.start')) {
        console.log('← turn.start received')
      } else if (msg.includes('Path:turn.end')) {
        const totalBytes = audioChunks.reduce((s, b) => s + b.length, 0)
        console.log(`\n← turn.end received!`)
        console.log(`\n✓ TEST PASSED: ${audioChunks.length} chunks, ${totalBytes} bytes total`)
        clearTimeout(timeout)
        ws.close()
        resolveAudio(totalBytes)
      } else if (msg.includes('Path:response')) {
        console.log('← response received (synthesis starting...)')
      } else {
        console.log(`← Unknown message: ${msg.slice(0, 100)}`)
      }
    }
  }
  
  ws.onclose = (event) => {
    console.log(`\nWebSocket closed: code=${event.code} reason="${event.reason}"`)
    const totalBytes = audioChunks.reduce((s, b) => s + b.length, 0)
    if (totalBytes === 0 && event.code !== 1000) {
      clearTimeout(timeout)
      rejectAudio(new Error(`WebSocket closed with ${event.code}: ${event.reason}`))
    }
  }
  
  ws.onerror = (err) => {
    console.error(`WebSocket error: ${err.message}`)
    clearTimeout(timeout)
    rejectAudio(err)
  }
  
  try {
    const totalBytes = await audioPromise
    console.log(`\n✓ SUCCESS: Edge TTS returned ${totalBytes} bytes of audio`)
    process.exit(0)
  } catch (err) {
    console.error(`\n✗ FAILED: ${err.message}`)
    process.exit(1)
  }
}

testEdgeTTS()
