import { useEffect, useRef } from 'react';
import { attachCanvasInput } from '../canvas-input';
import { startScoreLoop } from '../loop';
import { usePlayer } from '../store';

/**
 * The player's score canvas (layouts under 900 px; the editor is the Music screen). Drawn by
 * `startScoreLoop` outside React; this component only mounts it.
 */
export function ScoreView() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const voices = usePlayer((s) => s.compiled.voices.length);
  const title = usePlayer((s) => s.piece.meta.title);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const stopLoop = startScoreLoop(el, tip.current);
    const detach = attachCanvasInput(el);
    return () => {
      stopLoop();
      detach();
    };
  }, []);

  return (
    <div className="stage" data-testid="stage">
      <canvas
        ref={canvas}
        id="score"
        role="img"
        aria-label={`${voices} pitch lines over time: ${title}. Press Space to play and pause.`}
      />
      <div ref={tip} className="score-hover" data-testid="score-hover" aria-hidden="true" hidden />
    </div>
  );
}
