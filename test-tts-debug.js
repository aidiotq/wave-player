const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const https = require('https');

const agent = new https.Agent({ family: 4, keepAlive: false });

async function testTtsWithLogging() {
  console.log('[TTS TEST] Starting with detailed logging...');
  
  try {
    const tts = new MsEdgeTTS({
      enableLogger: true,
      agent,
      connectionTimeoutMs: 5500,
      synthesisTimeoutMs: 9000
    });
    
    console.log('[TTS TEST] Setting metadata...');
    await tts.setMetadata('ru-RU-DmitryNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU"><voice name="Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)"><prosody rate="+5%">Test voice synthesis.</prosody></voice></speak>`;
    
    console.log('[TTS TEST] Getting audio stream...');
    const { audioStream } = tts.rawToStream(ssml);
    
    const chunks = [];
    let chunkCount = 0;
    for await (const chunk of audioStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buf);
      chunkCount++;
      console.log(`[TTS TEST] Chunk ${chunkCount}: ${buf.length} bytes`);
    }
    
    const total = Buffer.concat(chunks);
    console.log(`[TTS TEST] ✓ SUCCESS: Got ${total.length} bytes of audio data`);
    
    tts.close();
    process.exit(0);
    
  } catch (err) {
    console.error('[TTS TEST] ✗ FAILED:', err.message);
    if (err.cause) console.error('[TTS TEST] Cause:', err.cause.message);
    console.error(err.stack);
    process.exit(1);
  }
}

testTtsWithLogging();
