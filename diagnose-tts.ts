import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import https from 'https'

const edgeIpv4Agent = new https.Agent({ family: 4, keepAlive: false })

async function diagnosticTest() {
  console.log('[TTS DIAGNOSTIC] Starting Edge TTS connection test...\n')
  
  const tts = new MsEdgeTTS({
    agent: edgeIpv4Agent,
    connectionTimeoutMs: 5500,
    synthesisTimeoutMs: 9000,
    enableLogger: true  // Enable all logging
  })

  try {
    console.log('[TTS DIAGNOSTIC] Setting metadata...')
    await tts.setMetadata('ru-RU-DmitryNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU"><voice name="Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)"><prosody pitch="+0Hz" rate="+5%" volume="+0%">Привет, проверка голоса Волны.</prosody></voice></speak>`
    
    console.log('[TTS DIAGNOSTIC] SSML to send:')
    console.log(ssml)
    console.log('\n[TTS DIAGNOSTIC] Initiating rawToStream...\n')
    
    const { audioStream } = tts.rawToStream(ssml)
    
    const chunks: Buffer[] = []
    let chunkCount = 0
    let totalBytes = 0
    
    audioStream.on('data', (chunk) => {
      chunkCount++
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      chunks.push(buf)
      totalBytes += buf.length
      console.log(`[TTS DIAGNOSTIC] Chunk ${chunkCount}: ${buf.length} bytes (total: ${totalBytes})`)
    })
    
    audioStream.on('end', () => {
      console.log(`[TTS DIAGNOSTIC] ✓ Stream ended successfully: ${chunkCount} chunks, ${totalBytes} bytes total`)
      if (totalBytes > 0) {
        console.log('[TTS DIAGNOSTIC] ✓ TEST PASSED - Audio buffer received')
      } else {
        console.log('[TTS DIAGNOSTIC] ✗ TEST FAILED - 0 bytes received')
      }
      process.exit(totalBytes > 0 ? 0 : 1)
    })
    
    audioStream.on('error', (err) => {
      console.error(`[TTS DIAGNOSTIC] ✗ Stream error: ${err.message}`)
      console.error(err.stack)
      process.exit(1)
    })
    
    // Hard timeout
    setTimeout(() => {
      console.error('[TTS DIAGNOSTIC] ✗ Diagnostic test timed out after 15 seconds')
      process.exit(1)
    }, 15000)
    
  } catch (err) {
    console.error(`[TTS DIAGNOSTIC] ✗ Error: ${err instanceof Error ? err.message : String(err)}`)
    console.error(err)
    process.exit(1)
  } finally {
    tts.close()
  }
}

diagnosticTest()
