import 'dotenv/config';
import { GoogleGenAI, Type } from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';

const PORT = Number(process.env.PORT) || 3000;
const VALID_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);

function getClients(): { ai: GoogleGenAI; ttsAi: GoogleGenAI } | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const ttsAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return { ai, ttsAi };
}

let cachedClients: { ai: GoogleGenAI; ttsAi: GoogleGenAI } | null = null;
function ensureClients(): { ai: GoogleGenAI; ttsAi: GoogleGenAI } | null {
  if (!cachedClients) {
    cachedClients = getClients();
  }
  return cachedClients;
}

interface DialogueBody {
  npcName?: string;
  npcRole?: string;
  npcArchetype?: string;
  cityName?: string;
  cityTier?: string;
  cityAlerted?: boolean;
  heroineLevel?: number;
  runeCount?: number;
  beaconsCount?: number;
  playerMessage?: string;
  history?: Array<{ speaker: string; text: string }>;
}

interface TtsBody {
  text?: string;
  voiceName?: string;
  stylePrompt?: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/npc/dialogue', async (req, res) => {
    const clients = ensureClients();
    if (!clients) {
      res.status(503).json({
        error: 'GEMINI_API_KEY не задан на сервере. Добавьте ключ в Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as DialogueBody;
    const npcName = String(body.npcName ?? 'Страж Эльдории').slice(0, 80);
    const npcRole = String(body.npcRole ?? 'Командир гарнизона').slice(0, 80);
    const npcArchetype = String(body.npcArchetype ?? 'knight').slice(0, 40);
    const cityName = String(body.cityName ?? 'Светлоград').slice(0, 80);
    const cityTier = String(body.cityTier ?? 'surface').slice(0, 32);
    const cityAlerted = Boolean(body.cityAlerted);
    const heroineLevel = Number(body.heroineLevel ?? 1);
    const runeCount = Number(body.runeCount ?? 0);
    const beaconsCount = Number(body.beaconsCount ?? 0);
    const playerMessage = String(body.playerMessage ?? 'Приветствую! Расскажи об этом месте.').slice(0, 400);
    const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

    const tierRu =
      cityTier === 'sky'
        ? 'парящая небесная цитадель'
        : cityTier === 'underground'
          ? 'подземный город-свод'
          : 'наземный укреплённый город';

    const historyText = history
      .map((h) => `${String(h.speaker).slice(0, 40)}: ${String(h.text).slice(0, 220)}`)
      .join('\n');

    const systemInstruction = `Ты — персонаж фэнтези-мира Эльдория по имени ${npcName}, твоя роль: ${npcRole} (архетип: ${npcArchetype}).
Ты находишься в поселении "${cityName}" (${tierRu}).
Игрок — девушка-командир и драконий всадник (уровень магии: ${heroineLevel}, рун силы: ${runeCount}, зажжённых маяков: ${beaconsCount}).
Статус города сейчас: ${cityAlerted ? 'ТРЕВОГА — стража насторожена или атакует из-за провокации, говори строго и с угрозой!' : 'МИРНЫЙ — город открыт для путницы, говори атмосферно и по делу.'}
Правила ответа:
- Отвечай только на живом, выразительном русском языке.
- Реплика должна быть короткой (2–3 предложения, до 280 символов), чтобы её удобно было слушать в озвучке.
- Упоминай реальные детали Эльдории: магию, рунные щиты, дракона, соседние наземные/небесные/подземные города, стражу, арканные барьеры или опасные подземные лабиринты, где сокрыты древние руны.
- Предложи 3 коротких варианта ответа игрока (до 55 символов каждый).`;

    try {
      const requestConfig = {
        contents: `${historyText ? `Предыдущий разговор:\n${historyText}\n\n` : ''}Командир спрашивает: "${playerMessage}"`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              replyText: {
                type: Type.STRING,
                description: 'Короткая выразительная реплика NPC на русском языке (2-3 предложения).',
              },
              mood: {
                type: Type.STRING,
                description: 'Эмоция персонажа: calm, proud, warning, mystical или grateful.',
              },
              choices: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Три коротких варианта реплик игрока на русском языке.',
              },
            },
          },
        },
      };

      let response;
      try {
        response = await clients.ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          ...requestConfig,
        });
      } catch (primaryErr) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : '';
        if (!/503|UNAVAILABLE|high demand/i.test(primaryMsg)) {
          throw primaryErr;
        }
        response = await clients.ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          ...requestConfig,
        });
      }

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw) as {
        replyText?: string;
        mood?: string;
        choices?: string[];
      };

      const replyText =
        typeof parsed.replyText === 'string' && parsed.replyText.trim().length > 0
          ? parsed.replyText.trim()
          : 'Рад видеть тебя под сводами нашего города, командир.';
      const choices =
        Array.isArray(parsed.choices) && parsed.choices.length > 0
          ? parsed.choices.slice(0, 3).map((c) => String(c))
          : [
              'Где найти древние руны в лабиринтах?',
              'Как устроена защита вашего города?',
              'До встречи, берегите стены.',
            ];

      res.json({
        replyText,
        mood: typeof parsed.mood === 'string' ? parsed.mood : 'calm',
        choices,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка генерации диалога Gemini';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/npc/tts', async (req, res) => {
    const clients = ensureClients();
    if (!clients) {
      res.status(503).json({
        error: 'GEMINI_API_KEY не задан на сервере. Добавьте ключ в Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as TtsBody;
    const text = String(body.text ?? '').trim().slice(0, 600);
    if (!text) {
      res.status(400).json({ error: 'Текст для озвучки пуст.' });
      return;
    }

    const requestedVoice = String(body.voiceName ?? 'Kore');
    const voiceName = VALID_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';
    const stylePrompt = String(
      body.stylePrompt ?? 'Выразительный голос персонажа фэнтези на русском языке, чёткая дикция',
    ).slice(0, 220);

    try {
      const response = await clients.ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: {
                  style: stylePrompt,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Модель TTS не вернула аудиопоток.' });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка озвучки Gemini TTS';
      res.status(502).json({ error: msg });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Eldoria server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
