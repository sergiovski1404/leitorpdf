
import { GoogleGenAI, Type, Modality } from "@google/genai";
import { PdfSection, VoiceName } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

interface PageData {
  text: string;
  base64Image: string;
}

/**
 * Processa o PDF com foco em NÃO PERDER NENHUMA PALAVRA.
 */
export async function enhancePdfText(pages: PageData[]): Promise<PdfSection[]> {
  const parts: any[] = [
    {
      text: `
        VOCÊ É UM REPRODUTOR FIEL E ORGANIZADOR VISUAL.
        SUA MISSÃO PRINCIPAL É A INTEGRIDADE TOTAL DO CONTEÚDO.

        REGRAS INVIOLÁVEIS:
        1. PROIBIDO RESUMIR OU PULAR: Você deve transcrever 100% do texto original. Não ignore introduções, prefácios, notas de rodapé ou descrições de unidades. 
        2. CONTEÚDO COMPLETO: Se o texto original diz "Esta unidade aborda...", você DEVE incluir exatamente essa frase.
        3. DESTAQUE ESTRATÉGICO: Use <b>...</b> apenas para realçar pontos que são vitais para provas (leis, prazos, conceitos chaves), mas NUNCA remova o texto ao redor.
        4. VISÃO: Use as imagens para descrever gráficos/tabelas e insira essa descrição no fluxo do texto de forma natural.
        5. ESTRUTURAÇÃO: Organize em títulos claros, mas mantenha a sequência original.
        6. FORMATO: JSON (Array de objetos com 'title' e 'content').

        NÃO DEIXE NADA DE FORA. O usuário precisa ler o documento INTEIRO através da sua organização.
      `
    }
  ];

  pages.forEach((page, index) => {
    parts.push({
      inlineData: { mimeType: "image/jpeg", data: page.base64Image }
    });
    parts.push({
      text: `PÁGINA ${index + 1} - CONTEÚDO BRUTO: ${page.text}`
    });
  });

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: { parts },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              content: { type: Type.STRING, description: "Texto integral com 100% das palavras originais e tags <b>." },
            },
            required: ["title", "content"],
          },
        },
      },
    });

    const data = JSON.parse(response.text || "[]");
    
    return data.map((item: any, index: number) => ({
      id: `sec-${index}-${Date.now()}`,
      title: item.title,
      content: item.content,
      originalText: item.content
    }));
  } catch (e) {
    console.error("Falha na IA, usando extração bruta.", e);
    const fullText = pages.map(p => p.text).join("\n\n");
    return [{ id: 'raw', title: 'Documento Completo', content: fullText, originalText: fullText }];
  }
}

export async function generateSpeech(text: string, voice: VoiceName): Promise<Uint8Array> {
  // Limpamos tags para a narração não ler "abre b"
  const cleanText = text.replace(/<[^>]*>/g, '');
  
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-preview-tts",
    contents: [{ parts: [{ text: `Leia o texto a seguir com tom profissional e humano: ${cleanText}` }] }],
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) throw new Error("Áudio não gerado.");

  return decode(base64Audio);
}

function decode(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export async function decodeAudioBuffer(data: Uint8Array, ctx: AudioContext): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
  const channelData = buffer.getChannelData(0);
  for (let i = 0; i < dataInt16.length; i++) {
    channelData[i] = dataInt16[i] / 32768.0;
  }
  return buffer;
}
