export type NpcArchetype = 'knight' | 'archmage' | 'forgemaster' | 'sentinel' | 'envoy';

export interface VoiceProfile {
  voiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  stylePrompt: string;
  accentColor: string;
}

export const VOICE_PROFILES: Record<NpcArchetype, VoiceProfile> = {
  knight: {
    voiceName: 'Fenrir',
    stylePrompt:
      'Уверенный, благородный и строгий голос рыцаря-командира стражи на русском языке, с твёрдыми командирскими интонациями',
    accentColor: '#e0a952',
  },
  archmage: {
    voiceName: 'Kore',
    stylePrompt:
      'Величественный, спокойный и загадочный голос верховного мага на русском языке, с мудрой размеренной речью',
    accentColor: '#67e8f9',
  },
  forgemaster: {
    voiceName: 'Charon',
    stylePrompt:
      'Низкий, основательный, чуть хрипловатый голос мастера подземных кузниц на русском языке, звучит глубоко и весомо',
    accentColor: '#fb923c',
  },
  sentinel: {
    voiceName: 'Zephyr',
    stylePrompt:
      'Чистый, возвышенный и внимательный голос стража небесной цитадели на русском языке',
    accentColor: '#93c5fd',
  },
  envoy: {
    voiceName: 'Puck',
    stylePrompt:
      'Живой, дружелюбный и выразительный голос городского вестника и проводника на русском языке',
    accentColor: '#86efac',
  },
};

export interface NpcDialogueRequest {
  npcName: string;
  npcRole: string;
  npcArchetype: NpcArchetype;
  cityName: string;
  cityTier: 'surface' | 'sky' | 'underground' | 'sanctuary';
  cityAlerted: boolean;
  heroineLevel: number;
  runeCount: number;
  beaconsCount: number;
  playerMessage: string;
  history: Array<{ speaker: string; text: string }>;
}

export interface NpcDialogueResponse {
  replyText: string;
  mood: string;
  choices: string[];
}

export class VoiceDialogueClient {
  private currentAudio: HTMLAudioElement | null = null;
  private currentUrl: string | null = null;
  private readonly ttsCache = new Map<string, string>();
  private activeRequestId = 0;

  public stop(): void {
    this.activeRequestId++;
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.src = '';
      this.currentAudio = null;
    }
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl);
      this.currentUrl = null;
    }
  }

  public async requestNpcReply(payload: NpcDialogueRequest): Promise<NpcDialogueResponse> {
    const res = await fetch('/api/npc/dialogue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as NpcDialogueResponse & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Ошибка сервера диалогов (${res.status})`);
    }
    return data;
  }

  public async speakText(
    text: string,
    archetype: NpcArchetype,
    onState?: (speaking: boolean, error?: string) => void,
  ): Promise<void> {
    this.stop();
    const reqId = this.activeRequestId;
    const profile = VOICE_PROFILES[archetype] ?? VOICE_PROFILES.envoy;
    const cacheKey = `${archetype}:${text}`;

    try {
      onState?.(true);
      let base64Audio = this.ttsCache.get(cacheKey);
      if (!base64Audio) {
        const res = await fetch('/api/npc/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            voiceName: profile.voiceName,
            stylePrompt: profile.stylePrompt,
          }),
        });
        const data = (await res.json()) as { audioBase64?: string; error?: string };
        if (reqId !== this.activeRequestId) return;
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || `Ошибка озвучки Gemini (${res.status})`);
        }
        base64Audio = data.audioBase64;
        if (this.ttsCache.size > 36) {
          const oldest = this.ttsCache.keys().next().value;
          if (oldest !== undefined) this.ttsCache.delete(oldest);
        }
        this.ttsCache.set(cacheKey, base64Audio);
      }

      if (reqId !== this.activeRequestId) return;

      const binary = atob(base64Audio);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      this.currentUrl = url;

      const audio = new Audio(url);
      this.currentAudio = audio;
      audio.onended = () => {
        if (this.currentUrl === url) {
          URL.revokeObjectURL(url);
          this.currentUrl = null;
        }
        if (reqId === this.activeRequestId) {
          onState?.(false);
        }
      };
      audio.onerror = () => {
        if (this.currentUrl === url) {
          URL.revokeObjectURL(url);
          this.currentUrl = null;
        }
        if (reqId === this.activeRequestId) {
          onState?.(false, 'Не удалось воспроизвести аудиопоток WAV');
        }
      };
      await audio.play();
    } catch (err) {
      if (reqId === this.activeRequestId) {
        onState?.(false, err instanceof Error ? err.message : 'Ошибка озвучки');
      }
    }
  }
}
