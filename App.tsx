
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { 
  Volume2, 
  Play, 
  Pause, 
  ChevronRight, 
  ChevronLeft,
  Loader2,
  X,
  Plus,
  Check,
  Eye,
  Sparkles,
  Sun,
  Moon
} from 'lucide-react';
import { PdfSection, VoiceName } from './types';
import { enhancePdfText, generateSpeech, decodeAudioBuffer } from './services/geminiService';

// @ts-ignore
const pdfjsLib = window['pdfjs-dist/build/pdf'];
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const VOICES: {id: VoiceName, label: string, desc: string}[] = [
  { id: 'Zephyr', label: 'Zephyr', desc: 'Narrador Padrão' },
  { id: 'Kore', label: 'Kore', desc: 'Voz Feminina Suave' },
  { id: 'Puck', label: 'Puck', desc: 'Voz Masculina Jovem' },
  { id: 'Charon', label: 'Charon', desc: 'Voz Profunda e Séria' },
  { id: 'Fenrir', label: 'Fenrir', desc: 'Voz Clássica' }
];

export default function App() {
  const [sections, setSections] = useState<PdfSection[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStatus, setProcessingStatus] = useState<string>('');
  const [currentSectionIndex, setCurrentSectionIndex] = useState<number>(0);
  const [isAudioLoading, setIsAudioLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<VoiceName>('Zephyr');
  const [showVoices, setShowVoices] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('voxreader-theme') === 'dark';
    }
    return false;
  });
  
  const [currentSentenceIndex, setCurrentSentenceIndex] = useState<number>(-1);
  const activeRef = useRef<HTMLSpanElement>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Cache de Áudio para Pre-buffering Otimizado
  const audioCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const preloadingRef = useRef<Set<string>>(new Set());

  // Memoizar as sentenças da seção atual para evitar re-calculos
  const currentSentences = useMemo(() => {
    if (!sections[currentSectionIndex]) return [];
    const text = sections[currentSectionIndex].content;
    return text.match(/[^.!?]+[.!?]+(?:\s|$)/g) || [text];
  }, [sections, currentSectionIndex]);

  useEffect(() => {
    if (isDarkMode) {
      document.body.classList.add('dark');
      document.body.style.backgroundColor = '#121212';
      document.body.style.color = '#E5E5E5';
      localStorage.setItem('voxreader-theme', 'dark');
    } else {
      document.body.classList.remove('dark');
      document.body.style.backgroundColor = '#FCFCFC';
      document.body.style.color = '#171717';
      localStorage.setItem('voxreader-theme', 'light');
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (activeRef.current && isPlaying) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [currentSentenceIndex, isPlaying]);

  const getCacheKey = useCallback((voice: VoiceName, sectionIdx: number, sentenceIdx: number) => {
    return `${voice}-${sectionIdx}-${sentenceIdx}`;
  }, []);

  const clearAudioCache = useCallback(() => {
    audioCacheRef.current.clear();
    preloadingRef.current.clear();
  }, []);

  const preloadSentence = useCallback(async (v: VoiceName, sIdx: number, sentIdx: number, sentences: string[]) => {
    const key = getCacheKey(v, sIdx, sentIdx);
    if (sentIdx >= sentences.length || audioCacheRef.current.has(key) || preloadingRef.current.has(key)) return;
    
    preloadingRef.current.add(key);
    try {
      if (!audioContextRef.current) audioContextRef.current = new AudioContext();
      const audioData = await generateSpeech(sentences[sentIdx], v);
      const buffer = await decodeAudioBuffer(audioData, audioContextRef.current);
      audioCacheRef.current.set(key, buffer);
    } catch (e) {
      console.error(`Falha ao carregar frase ${sentIdx} da seção ${sIdx}`, e);
    } finally {
      preloadingRef.current.delete(key);
    }
  }, [getCacheKey]);

  // Efeito de Gerenciamento da Janela de Pre-buffering
  useEffect(() => {
    if (currentSentences.length === 0) return;

    // Carregar a frase atual e as próximas 5 para garantir fluidez total
    const start = Math.max(0, isPlaying ? currentSentenceIndex : 0);
    const end = Math.min(currentSentences.length, start + 5);

    for (let i = start; i < end; i++) {
      preloadSentence(selectedVoice, currentSectionIndex, i, currentSentences);
    }
  }, [currentSentences, currentSectionIndex, currentSentenceIndex, selectedVoice, isPlaying, preloadSentence]);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    setSections([]);
    clearAudioCache();

    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const pagesData: {text: string, base64Image: string}[] = [];
      
      for (let i = 1; i <= pdf.numPages; i++) {
        setProcessingStatus(`Lendo página ${i}...`);
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const text = textContent.items.map((item: any) => item.str).join(' ');
        
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (context) {
          canvas.height = viewport.height;
          canvas.width = viewport.width;
          await page.render({ canvasContext: context, viewport }).promise;
          const base64Image = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
          pagesData.push({ text, base64Image });
        }
      }

      setProcessingStatus("IA processando integridade total...");
      const enhanced = await enhancePdfText(pagesData.slice(0, 15));
      setSections(enhanced);
      setCurrentSectionIndex(0);
      setCurrentSentenceIndex(-1);
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsProcessing(false);
    }
  };

  const stopAudio = useCallback(() => {
    if (audioSourceRef.current) {
      audioSourceRef.current.stop();
      audioSourceRef.current = null;
    }
    setIsPlaying(false);
    setCurrentSentenceIndex(-1);
  }, []);

  const playSequentially = useCallback(async (sentences: string[], index: number) => {
    if (index >= sentences.length || !isPlaying) {
      if (index >= sentences.length) stopAudio();
      return;
    }

    setCurrentSentenceIndex(index);
    const key = getCacheKey(selectedVoice, currentSectionIndex, index);
    let buffer = audioCacheRef.current.get(key);
    
    if (!buffer) {
      setIsAudioLoading(true);
      // Se não estiver no cache, esperamos a geração (isso deve ser raro com o pre-buffering agressivo)
      try {
        if (!audioContextRef.current) audioContextRef.current = new AudioContext();
        const audioData = await generateSpeech(sentences[index], selectedVoice);
        buffer = await decodeAudioBuffer(audioData, audioContextRef.current);
        audioCacheRef.current.set(key, buffer);
      } catch (e) {
        console.error(e);
        setIsPlaying(false);
        return;
      } finally {
        setIsAudioLoading(false);
      }
    }

    if (buffer && isPlaying) {
      const source = audioContextRef.current!.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContextRef.current!.destination);
      source.onended = () => {
        // Limpeza agressiva: removemos apenas se já tivermos avançado
        // (mantemos o buffer por um momento se o usuário quiser repetir, opcional)
        playSequentially(sentences, index + 1);
      };
      
      audioSourceRef.current = source;
      source.start();
    }
  }, [isPlaying, selectedVoice, currentSectionIndex, getCacheKey, stopAudio]);

  const togglePlay = () => {
    if (isPlaying) { 
      stopAudio(); 
      return; 
    }
    if (sections.length === 0) return;

    setIsPlaying(true);
    // Reinicia da frase 0 se não houver progresso anterior na seção
    const startIndex = currentSentenceIndex === -1 ? 0 : currentSentenceIndex;
    playSequentially(currentSentences, startIndex);
  };

  const navigate = (dir: number) => {
    stopAudio();
    // Ao navegar, mudamos a seção, o useEffect de pre-buffering cuidará de carregar as novas frases
    setCurrentSectionIndex(p => Math.max(0, Math.min(sections.length - 1, p + dir)));
    setCurrentSentenceIndex(-1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderSentence = (content: string, index: number) => {
    const isActive = currentSentenceIndex === index;
    const formatted = content.replace(/<b>(.*?)<\/b>/g, '<span class="exam-highlight">$1</span>');
    
    return (
      <span 
        key={index}
        ref={isActive ? activeRef : null}
        className={`sentence-unit ${isPlaying ? (isActive ? 'sentence-active' : 'sentence-inactive') : ''}`}
        dangerouslySetInnerHTML={{ 
          __html: (isActive ? '<span class="reading-guide-marker"></span>' : '') + formatted 
        }}
      />
    );
  };

  return (
    <div className={`min-h-screen flex flex-col selection:bg-yellow-500/30 selection:text-current ${isDarkMode ? 'dark' : ''}`}>
      <nav className={`fixed top-0 left-0 right-0 h-20 px-10 flex items-center justify-between z-30 backdrop-blur-md border-b transition-colors duration-500 ${isDarkMode ? 'bg-neutral-900/70 border-neutral-800' : 'bg-white/70 border-neutral-100'}`}>
        <div className="flex items-center gap-6">
          <button onClick={() => fileInputRef.current?.click()} className={`flex items-center gap-3 transition-all group ${isDarkMode ? 'text-neutral-500 hover:text-white' : 'text-neutral-400 hover:text-black'}`}>
            <div className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all ${isDarkMode ? 'border-neutral-700 group-hover:bg-white group-hover:text-black' : 'border-neutral-200 group-hover:bg-black group-hover:text-white'}`}>
              <Plus size={16} />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] hidden sm:block">Novo PDF</span>
          </button>
          <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="application/pdf" className="hidden" />
        </div>
        
        <div className="flex items-center gap-6">
          {sections.length > 0 && (
            <div className={`flex items-center gap-2 px-3 py-1 border rounded-full transition-colors ${isDarkMode ? 'bg-yellow-900/20 border-yellow-800/30 text-yellow-500' : 'bg-yellow-100 border-yellow-200 text-yellow-800'}`}>
              <Sparkles size={12} className={isDarkMode ? 'text-yellow-500' : 'text-yellow-600'} />
              <span className="text-[10px] font-bold uppercase tracking-[0.1em]">Destaques Ativos</span>
            </div>
          )}
          
          <button 
            onClick={() => setIsDarkMode(!isDarkMode)}
            className={`p-2 rounded-full transition-all ${isDarkMode ? 'bg-neutral-800 text-yellow-400 hover:bg-neutral-700' : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200'}`}
            title={isDarkMode ? "Ativar Modo Claro" : "Ativar Modo Escuro"}
          >
            {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </nav>

      <main className="flex-1 max-w-[80%] mx-auto pt-36 pb-64 px-10 w-full">
        {isProcessing && (
          <div className="h-[60vh] flex flex-col items-center justify-center text-center space-y-6">
            <div className={`w-12 h-12 border-t-2 rounded-full animate-spin ${isDarkMode ? 'border-white' : 'border-black'}`}></div>
            <p className={`text-[10px] font-bold uppercase tracking-widest ${isDarkMode ? 'text-neutral-500' : 'text-neutral-400'}`}>{processingStatus}</p>
          </div>
        )}

        {sections.length > 0 && !isProcessing && (
          <article className="animate-in fade-in duration-1000">
            <header className={`mb-20 transition-all duration-700 ${isPlaying ? 'opacity-20 scale-95 blur-sm' : ''}`}>
              <div className="flex items-center gap-4 mb-6">
                <span className={`h-[1px] w-12 ${isDarkMode ? 'bg-white' : 'bg-black'}`}></span>
                <span className={`text-[10px] font-bold uppercase tracking-[0.4em] ${isDarkMode ? 'text-neutral-500' : 'text-neutral-400'}`}>Seção {currentSectionIndex + 1} de {sections.length}</span>
              </div>
              <h2 className={`serif-reading text-7xl font-bold leading-none tracking-tighter transition-colors duration-500 ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>
                {sections[currentSectionIndex].title}
              </h2>
            </header>
            
            <div className={`serif-reading text-4xl md:text-5xl leading-[1.9] text-justify transition-colors duration-500 ${currentSectionIndex === 0 ? 'drop-cap' : ''} ${isDarkMode ? 'text-neutral-300' : 'text-neutral-800'}`}>
              {currentSentences.map((s, i) => renderSentence(s, i))}
            </div>
          </article>
        )}

        {!isProcessing && sections.length === 0 && (
          <div className="h-[70vh] flex flex-col items-center justify-center text-center">
            <h1 className={`serif-reading text-[10vw] leading-none mb-8 italic transition-colors duration-500 ${isDarkMode ? 'text-white' : 'text-neutral-900'}`}>VoxReader.</h1>
            <p className={`max-w-sm mx-auto mb-10 transition-colors duration-500 ${isDarkMode ? 'text-neutral-500' : 'text-neutral-400'}`}>Integridade total de texto com foco inteligente para seus estudos.</p>
            <button onClick={() => fileInputRef.current?.click()} className={`px-10 py-4 text-[10px] font-bold uppercase tracking-[0.4em] rounded-full hover:scale-105 transition-all shadow-xl ${isDarkMode ? 'bg-white text-black' : 'bg-black text-white'}`}>Upload</button>
          </div>
        )}
      </main>

      {sections.length > 0 && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center w-full max-w-xs px-6">
          {showVoices && (
            <div className={`mb-4 border shadow-2xl rounded-[2rem] p-3 w-full animate-in slide-in-from-bottom-4 transition-all duration-500 ${isDarkMode ? 'bg-neutral-800 border-neutral-700 shadow-black/40' : 'bg-white border-neutral-100'}`}>
              {VOICES.map(v => (
                <button key={v.id} onClick={() => { setSelectedVoice(v.id); setShowVoices(false); stopAudio(); clearAudioCache(); }} className={`w-full text-left px-5 py-3 rounded-2xl text-xs font-bold transition-all ${selectedVoice === v.id ? (isDarkMode ? 'bg-white text-black' : 'bg-black text-white') : (isDarkMode ? 'hover:bg-neutral-700 text-neutral-500' : 'hover:bg-neutral-50 text-neutral-400')}`}>
                  {v.label} <span className="text-[9px] opacity-40 ml-2">{v.desc}</span>
                </button>
              ))}
            </div>
          )}
          <div className={`backdrop-blur-xl border shadow-2xl rounded-full px-6 py-4 flex items-center gap-6 float-animation transition-all duration-500 ${isDarkMode ? 'bg-neutral-900/90 border-neutral-700 shadow-black/60' : 'bg-white/90 border-neutral-100 shadow-neutral-200'}`}>
            <button onClick={() => navigate(-1)} disabled={currentSectionIndex === 0} className={`disabled:opacity-10 transition-colors ${isDarkMode ? 'text-white' : 'text-black'}`}><ChevronLeft size={20}/></button>
            <button onClick={togglePlay} className={`w-12 h-12 flex items-center justify-center rounded-full transition-all ${isPlaying ? (isDarkMode ? 'bg-white text-black shadow-xl shadow-white/10' : 'bg-black text-white shadow-xl') : (isDarkMode ? 'bg-neutral-800 text-white' : 'bg-neutral-100 text-black')}`}>
              {isAudioLoading ? <Loader2 size={20} className="animate-spin" /> : isPlaying ? <Pause size={20} fill="currentColor"/> : <Play size={20} fill="currentColor" className="ml-1"/>}
            </button>
            <button onClick={() => navigate(1)} disabled={currentSectionIndex === sections.length - 1} className={`disabled:opacity-10 transition-colors ${isDarkMode ? 'text-white' : 'text-black'}`}><ChevronRight size={20}/></button>
            <button onClick={() => setShowVoices(!showVoices)} className={`transition-colors ${showVoices ? (isDarkMode ? 'text-yellow-400' : 'text-black') : (isDarkMode ? 'text-neutral-600 hover:text-white' : 'text-neutral-300 hover:text-black')}`}><Volume2 size={20}/></button>
          </div>
        </div>
      )}

      {/* Barra de Progresso Geral */}
      {sections.length > 0 && (
        <div className={`fixed bottom-0 left-0 right-0 h-1 z-50 transition-colors duration-500 ${isDarkMode ? 'bg-neutral-800/30' : 'bg-neutral-100/30'}`}>
           <div className={`h-full transition-all duration-700 ease-out ${isDarkMode ? 'bg-white' : 'bg-black'}`} style={{ width: `${((currentSectionIndex + 1) / sections.length) * 100}%` }} />
        </div>
      )}
    </div>
  );
}
