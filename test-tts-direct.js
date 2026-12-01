const https = require('https');
const WebSocket = require('ws');
const crypto = require('crypto');
const { hashSecMsGecV2 } = require('./node_modules/msedge-tts/dist/SecMsGec');

const TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_VERSION = '158.0.4370.45';

async function generateSecMsGec(clockOffsetMs) {
  const offset = clockOffsetMs || 0;
  const ticks = Math.floor((Date.now() + offset) / 1000) + 11644473600;
  const rounded = ticks - (ticks % 300);
  const windowsTicks = rounded * 10000000;
  return hashSecMsGecV2(`${windowsTicks}${TRUSTED_TOKEN}`);
}

async function testDirectWS() {
  const secMsGec = await generateSecMsGec(0);
  const connId = crypto.randomUUID().replace(/-/g, '');
  const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=2-${EDGE_VERSION}&ConnectionId=${connId}`;

  console.log('[DIRECT TEST] URL length:', wsUrl.length);

  const ws = new WebSocket(wsUrl, {
    headers: {
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/${EDGE_VERSION}`,
      'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold'
    },
    agent: new https.Agent({ family: 4, keepAlive: false }),
    perMessageDeflate: false
  });

  ws.binaryType = 'arraybuffer';

  const audioChunks = [];
  let gotTurnEnd = false;
  let ssmlSent = false;
  const reqId = crypto.randomBytes(16).toString('hex');
  const AUDIO_DELIM = Buffer.from('Path:audio\r\n');

  return new Promise(function(resolve, reject) {
    const timer = setTimeout(function() {
      ws.close();
      reject(new Error('Direct WebSocket timed out'));
    }, 15000);

    ws.on('open', function() {
      console.log('[DIRECT TEST] WebSocket opened!');
      const configMsg = 'Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n' +
        '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}';
      ws.send(configMsg);
      console.log('[DIRECT TEST] Config sent');
    });

    ws.on('message', function(data, isBinary) {
      const buf = Buffer.from(data instanceof ArrayBuffer ? data : data);

      if (!isBinary) {
        const text = buf.toString('utf8');
        if (text.includes('Path:turn.start')) {
          console.log('[DIRECT TEST] Got turn.start, sending SSML...');
          if (!ssmlSent) {
            ssmlSent = true;
            const ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ru-RU"><voice name="Microsoft Server Speech Text to Speech Voice (ru-RU, DmitryNeural)"><prosody rate="+5%">Test voice synthesis.</prosody></voice></speak>';
            const ssmlMsg = 'X-RequestId:' + reqId + '\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n' + ssml;
            ws.send(ssmlMsg);
            console.log('[DIRECT TEST] SSML sent');
          }
        } else if (text.includes('Path:response')) {
          console.log('[DIRECT TEST] Got response:', text.slice(0, 100));
        } else if (text.includes('Path:turn.end')) {
          console.log('[DIRECT TEST] Got turn.end!');
          gotTurnEnd = true;
          ws.close();
        } else {
          console.log('[DIRECT TEST] Text message:', text.slice(0, 100));
        }
      } else {
        const markerIdx = buf.indexOf(AUDIO_DELIM);
        if (markerIdx !== -1) {
          const audioPart = buf.slice(markerIdx + AUDIO_DELIM.length);
          audioChunks.push(audioPart);
          process.stdout.write('[DIRECT TEST] Audio chunk: ' + audioPart.length + ' bytes\n');
        } else {
          console.log('[DIRECT TEST] Binary msg:', buf.length, 'bytes, start:', buf.slice(0, 20).toString('hex'));
        }
      }
    });

    ws.on('error', function(e) {
      clearTimeout(timer);
      console.error('[DIRECT TEST] Error:', e.message);
      reject(e);
    });

    ws.on('close', function(code, reason) {
      clearTimeout(timer);
      console.log('[DIRECT TEST] Closed:', code, reason.toString());
      const totalBytes = audioChunks.reduce(function(s, b) { return s + b.length; }, 0);
      if (totalBytes > 0) {
        console.log('[DIRECT TEST] Got ' + totalBytes + ' bytes of audio. Turn ended: ' + gotTurnEnd);
        resolve(Buffer.concat(audioChunks));
      } else {
        reject(new Error('WebSocket closed without audio (code: ' + code + ')'));
      }
    });
  });
}

testDirectWS().then(function(buf) {
  console.log('[DIRECT TEST] SUCCESS! Got', buf.length, 'bytes of audio');
  process.exit(0);
}).catch(function(err) {
  console.error('[DIRECT TEST] FAILED:', err.message);
  process.exit(1);
});
