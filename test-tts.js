const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const https = require('https');
const fs = require('fs');

const agent = new https.Agent({ family: 4, keepAlive: false });

async function testTts() {
  console.log('[TTS TEST] Starting Edge Neural TTS test...');
  
  try {
    const tts = new MsEdgeTTS({ agent, connectionTimeoutMs: 5500, synthesisTimeoutMs: 9000 });
    
    console.log('[TTS TEST] Setting metadata...');
    await tts.setMetadata('ru-RU-DmitryNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU"><voice name="Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)"><prosody rate="+5%">Привет! Это тест голоса AI диджея с кавычками "вот такие".</prosody></voice></speak>`;
    
    console.log('[TTS TEST] Synthesizing SSML...');
    const { audioStream } = tts.rawToStream(ssml);
    
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    
    const total = Buffer.concat(chunks);
    console.log('[TTS TEST] ✓ SUCCESS! Audio size:', total.length, 'bytes');
    
    if (total.length > 256) {
      fs.writeFileSync('./tts_test.mp3', total);
      console.log('[TTS TEST] Saved to tts_test.mp3');
    } else {
      console.error('[TTS TEST] ✗ Audio too small or empty!');
      process.exit(1);
    }
    
    tts.close();
    console.log('[TTS TEST] Connection closed. Test completed successfully!');
    
  } catch (err) {
    console.error('[TTS TEST] ✗ FAILED:', err.message);
    console.error(err);
    process.exit(1);
  }
}

testTts();
