import { useEffect, useMemo, useRef, useState } from "react";
import { registerE2EHook } from "../board/e2eHook";
import { useEquippedCosmetic } from "../../shop/useEquippedCosmetic";
import type { ChessScene } from "./chessScene";
import type { ChessAction, Orientation } from "./types";

interface Props {
  fen: string;
  legalActions: ChessAction[];
  myTurn: boolean;
  orientation: Orientation;
  lastMove: { from: string; to: string } | null;
  onMove: (action: ChessAction) => void;
  /** Player clicked an illegal destination for the selected piece. */
  onIllegal?: () => void;
  /** Called with all promotion variants of a move so the view shows a picker. */
  onPromote?: (options: ChessAction[]) => void;
}

/** WebGL 3D chess board. Mirrors ChessBoard's select/target/move logic, but
 *  renders a three.js scene and picks squares by raycast. Lazy-loads three. */
export function ChessBoard3D({ fen, legalActions, myTurn, orientation, lastMove, onMove, onIllegal, onPromote }: Props) {
  const [selected, setSelected] = useState<string | null>(null);

  const movableFrom = useMemo(() => new Set(legalActions.map((a) => a.from)), [legalActions]);
  const targets = useMemo(
    () => (selected ? legalActions.filter((a) => a.from === selected).map((a) => a.to) : []),
    [legalActions, selected],
  );
  const targetSet = useMemo(() => new Set(targets), [targets]);

  function onCellClick(square: string) {
    if (!myTurn) return;
    if (selected && targets.includes(square)) {
      const options = legalActions.filter((a) => a.from === selected && a.to === square);
      if (options.length > 1 && onPromote) {
        // Pawn promotion: let the player pick the piece (underpromotion incl.).
        onPromote(options);
      } else {
        const chosen = options.find((a) => a.promotion === "q") ?? options[0];
        if (chosen) onMove(chosen);
      }
      setSelected(null);
      return;
    }
    if (movableFrom.has(square)) {
      setSelected(square);
      return;
    }
    // A piece was up and the player clicked an illegal destination.
    if (selected) onIllegal?.();
    setSelected(null);
  }

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ChessScene | null>(null);
  const clickRef = useRef(onCellClick);
  clickRef.current = onCellClick;
  const viewRef = useRef({ fen, selected, targetSet, lastMove });
  viewRef.current = { fen, selected, targetSet, lastMove };
  // Тестовата кука (само под WebDriver) чете какво вижда играчът.
  const e2eRef = useRef({ fen, legalActions, selected, targets, myTurn });
  e2eRef.current = { fen, legalActions, selected, targets, myTurn };

  // Темата на дъската (козметика BOARD) — и в 3D, не само в 2D резервата.
  const board = useEquippedCosmetic("CHESS", "BOARD");
  const themeKey = board ? `${board.colors.a},${board.colors.b}` : "";
  const themeRef = useRef<{ a: string; b: string } | null>(null);
  themeRef.current = board ? board.colors : null;

  useEffect(() => {
    let scene: ChessScene | null = null;
    let ro: ResizeObserver | null = null;
    let unhook = () => {};
    let cancelled = false;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const width = () => Math.max(280, wrap.clientWidth);
    void import("./chessScene")
      .then(({ ChessScene }) => {
        if (cancelled) return;
        const s = new ChessScene(canvas, width(), orientation);
        scene = s;
        sceneRef.current = s;
        s.setBoardTheme(themeRef.current);
        const v = viewRef.current;
        s.setState(v.fen, { selected: v.selected, targets: v.targetSet, last: v.lastMove });
        ro = new ResizeObserver(() => s.resize(width()));
        ro.observe(wrap);
        unhook = registerE2EHook("chess", {
          screenPoint: (id) => s.screenPoint(String(id), canvas.getBoundingClientRect()),
          view: () => {
            const e = e2eRef.current;
            return { fen: e.fen, legal: e.legalActions, selected: e.selected, targets: e.targets, myTurn: e.myTurn };
          },
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unhook();
      ro?.disconnect();
      scene?.destroy();
      sceneRef.current = null;
    };
    // orientation is fixed for a match
  }, [orientation]);

  useEffect(() => {
    sceneRef.current?.setState(fen, { selected, targets: targetSet, last: lastMove });
  }, [fen, selected, targetSet, lastMove]);

  useEffect(() => {
    sceneRef.current?.setBoardTheme(themeRef.current);
  }, [themeKey]);

  function onClick(e: React.PointerEvent) {
    const scene = sceneRef.current;
    const canvas = canvasRef.current;
    if (!scene || !canvas) return;
    const sq = scene.pick(e.clientX, e.clientY, canvas.getBoundingClientRect());
    if (sq) clickRef.current(sq);
  }

  return (
    <div
      ref={wrapRef}
      className="chess-gl"
      style={{
        width: "min(90vw, 72vh, 780px)",
        borderRadius: "16px",
        overflow: "hidden",
        lineHeight: 0,
      }}
    >
      <canvas
        ref={canvasRef}
        data-board-canvas="chess"
        onPointerUp={onClick}
        style={{ width: "100%", height: "auto", display: "block", cursor: myTurn ? "pointer" : "default" }}
      />
    </div>
  );
}
