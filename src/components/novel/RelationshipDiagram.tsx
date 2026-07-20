// ============================================================
// 角色关系图 — SVG 交互式关系图谱
// ============================================================

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { X, RotateCcw, Users } from "lucide-react";
import type { NovelCharacter } from "../../types/novel";

// ==================== Types ====================

interface RelationshipDiagramProps {
  characters: NovelCharacter[];
  onClose: () => void;
}

interface NodePosition {
  x: number;
  y: number;
}

interface RelationshipLink {
  sourceId: string;
  targetId: string;
  label: string;
}

// ==================== Constants ====================

const ROLE_COLORS: Record<string, string> = {
  主角: "#c5a45d",
  反派: "#ef4444",
  配角: "#3b82f6",
};

const DEFAULT_COLOR = "#6b7280";
const NODE_RADIUS = 32;
const LABEL_MAX_LEN = 16;

// ==================== Helpers ====================

function getRoleColor(role: string): string {
  for (const [key, color] of Object.entries(ROLE_COLORS)) {
    if (role.includes(key)) return color;
  }
  return DEFAULT_COLOR;
}

function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) + "..." : text;
}

function detectRelationships(characters: NovelCharacter[]): RelationshipLink[] {
  const links: RelationshipLink[] = [];
  for (const char of characters) {
    if (!char.relationships) continue;
    const text = char.relationships;
    for (const other of characters) {
      if (other.id === char.id) continue;
      if (text.includes(other.name)) {
        // Avoid duplicate links (A->B and B->A)
        const exists = links.some(
          (l) =>
            (l.sourceId === char.id && l.targetId === other.id) ||
            (l.sourceId === other.id && l.targetId === char.id)
        );
        if (!exists) {
          links.push({ sourceId: char.id, targetId: other.id, label: truncate(other.name, LABEL_MAX_LEN) });
        }
      }
    }
  }
  return links;
}

function circularLayout(count: number, cx: number, cy: number, radius: number): NodePosition[] {
  if (count === 0) return [];
  if (count === 1) return [{ x: cx, y: cy }];
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2;
    return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
  });
}

// ==================== Component ====================

export default function RelationshipDiagram({ characters, onClose }: RelationshipDiagramProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [positions, setPositions] = useState<Record<string, NodePosition>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragOffset = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [dimensions, setDimensions] = useState({ width: 1200, height: 800 });

  // Auto-detect relationships
  const links = useMemo(() => detectRelationships(characters), [characters]);

  // Compute circular layout center and radius
  const layoutRadius = useMemo(() => {
    const minDim = Math.min(dimensions.width, dimensions.height);
    return Math.max(120, minDim * 0.35);
  }, [dimensions]);

  // Initialize or reset positions
  const resetLayout = useCallback(() => {
    const cx = dimensions.width / 2;
    const cy = dimensions.height / 2;
    const coords = circularLayout(characters.length, cx, cy, layoutRadius);
    const newPos: Record<string, NodePosition> = {};
    characters.forEach((c, i) => {
      newPos[c.id] = coords[i];
    });
    setPositions(newPos);
    setSelectedId(null);
  }, [characters, dimensions, layoutRadius]);

  // Initialize layout on mount
  useEffect(() => {
    resetLayout();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Track SVG container size
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) setDimensions({ width, height });
      }
    });
    observer.observe(svg.parentElement || svg);
    return () => observer.disconnect();
  }, []);

  // ---- Drag handlers ----

  const handleMouseDown = useCallback(
    (charId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      const pos = positions[charId];
      if (!pos) return;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      dragOffset.current = { dx: pos.x - mx, dy: pos.y - my };
      setDraggingId(charId);
    },
    [positions]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!draggingId) return;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setPositions((prev) => ({
        ...prev,
        [draggingId]: { x: mx + dragOffset.current.dx, y: my + dragOffset.current.dy },
      }));
    },
    [draggingId]
  );

  const handleMouseUp = useCallback(() => {
    setDraggingId(null);
  }, []);

  // ---- Click handler (select / deselect) ----

  const handleNodeClick = useCallback(
    (charId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setSelectedId((prev) => (prev === charId ? null : charId));
    },
    []
  );

  const handleCanvasClick = useCallback(() => {
    setSelectedId(null);
  }, []);

  // ---- Derived state ----

  const selectedChar = useMemo(
    () => characters.find((c) => c.id === selectedId) ?? null,
    [characters, selectedId]
  );

  const connectedIds = useMemo(() => {
    if (!selectedId) return new Set<string>();
    const ids = new Set<string>();
    for (const link of links) {
      if (link.sourceId === selectedId) ids.add(link.targetId);
      if (link.targetId === selectedId) ids.add(link.sourceId);
    }
    return ids;
  }, [selectedId, links]);

  // ==================== Render ====================

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 20px",
          borderBottom: "1px solid rgba(197,164,93,0.15)",
          background: "rgba(20,20,18,0.95)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Users size={20} style={{ color: "#c5a45d" }} />
          <span style={{ fontSize: 16, fontWeight: 600, color: "#ece6d2" }}>
            角色关系图
          </span>
          <span style={{ fontSize: 12, color: "rgba(236,230,210,0.5)", marginLeft: 8 }}>
            {characters.length} 个角色 · {links.length} 条关系
          </span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={resetLayout}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 14px",
              background: "rgba(197,164,93,0.12)",
              border: "1px solid rgba(197,164,93,0.25)",
              borderRadius: 6,
              color: "#c5a45d",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            <RotateCcw size={14} />
            重置布局
          </button>
          <button
            onClick={onClose}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 32,
              height: 32,
              background: "rgba(239,68,68,0.1)",
              border: "1px solid rgba(239,68,68,0.25)",
              borderRadius: 6,
              color: "#ef4444",
              cursor: "pointer",
            }}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main area */}
      <div style={{ flex: 1, display: "flex", position: "relative", overflow: "hidden" }}>
        {/* SVG Canvas */}
        <svg
          ref={svgRef}
          style={{ flex: 1, cursor: draggingId ? "grabbing" : "default" }}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onClick={handleCanvasClick}
        >
          <defs>
            {/* Glow filter for selected nodes */}
            <filter id="nodeGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
              <feColorMatrix
                in="blur"
                type="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.6 0"
              />
              <feMerge>
                <feMergeNode />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            {/* Arrow marker */}
            <marker
              id="arrowhead"
              markerWidth="8"
              markerHeight="6"
              refX="8"
              refY="3"
              orient="auto"
            >
              <polygon points="0 0, 8 3, 0 6" fill="rgba(197,164,93,0.4)" />
            </marker>
          </defs>

          {/* Connection lines */}
          {links.map((link, i) => {
            const s = positions[link.sourceId];
            const t = positions[link.targetId];
            if (!s || !t) return null;
            const isSelected = selectedId === link.sourceId || selectedId === link.targetId;
            const isHighlighted = selectedId !== null && isSelected;
            const opacity = selectedId === null ? 0.5 : isHighlighted ? 0.9 : 0.08;
            const strokeDasharray = isHighlighted ? "none" : "6 4";
            const strokeColor = isHighlighted ? "#c5a45d" : "rgba(197,164,93,0.35)";

            // Midpoint for label
            const mx = (s.x + t.x) / 2;
            const my = (s.y + t.y) / 2;

            return (
              <g key={i} style={{ opacity, transition: "opacity 0.2s" }}>
                <line
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  stroke={strokeColor}
                  strokeWidth={isHighlighted ? 2 : 1.2}
                  strokeDasharray={strokeDasharray}
                  markerEnd="url(#arrowhead)"
                />
                {isHighlighted && (
                  <text
                    x={mx}
                    y={my - 8}
                    textAnchor="middle"
                    fill="rgba(236,230,210,0.7)"
                    fontSize={11}
                    fontFamily='"Noto Serif SC", "Microsoft YaHei", sans-serif'
                  >
                    {link.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Character nodes */}
          {characters.map((char) => {
            const pos = positions[char.id];
            if (!pos) return null;
            const color = getRoleColor(char.role);
            const isSelected = selectedId === char.id;
            const isConnected = connectedIds.has(char.id);
            const dimmed = selectedId !== null && !isSelected && !isConnected;
            const opacity = dimmed ? 0.2 : 1;
            const filter = isSelected ? "url(#nodeGlow)" : undefined;

            return (
              <g
                key={char.id}
                style={{
                  opacity,
                  transition: "opacity 0.2s",
                  cursor: draggingId === char.id ? "grabbing" : "grab",
                }}
                onMouseDown={(e) => handleMouseDown(char.id, e)}
                onClick={(e) => handleNodeClick(char.id, e)}
              >
                {/* Node circle */}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={NODE_RADIUS}
                  fill={color}
                  fillOpacity={isSelected ? 0.35 : 0.18}
                  stroke={color}
                  strokeWidth={isSelected ? 3 : 1.8}
                  filter={filter}
                />
                {/* Inner accent circle */}
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={NODE_RADIUS * 0.55}
                  fill={color}
                  fillOpacity={0.3}
                  stroke="none"
                />
                {/* Name label below node */}
                <text
                  x={pos.x}
                  y={pos.y + NODE_RADIUS + 16}
                  textAnchor="middle"
                  fill={isSelected ? "#ece6d2" : "rgba(236,230,210,0.8)"}
                  fontSize={13}
                  fontWeight={isSelected ? 600 : 400}
                  fontFamily='"Noto Serif SC", "Microsoft YaHei", sans-serif'
                  style={{ pointerEvents: "none", userSelect: "none" }}
                >
                  {truncate(char.name, 8)}
                </text>
                {/* Role badge above node */}
                <text
                  x={pos.x}
                  y={pos.y - NODE_RADIUS - 8}
                  textAnchor="middle"
                  fill={color}
                  fontSize={10}
                  fontFamily='"Noto Serif SC", "Microsoft YaHei", sans-serif'
                  style={{ pointerEvents: "none", userSelect: "none" }}
                >
                  {char.role}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Side info card */}
        {selectedChar && (
          <div
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              width: 280,
              maxHeight: "calc(100% - 32px)",
              overflowY: "auto",
              background: "rgba(20,20,18,0.95)",
              border: "1px solid rgba(197,164,93,0.2)",
              borderRadius: 10,
              padding: "18px 16px",
              boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
            }}
          >
            {/* Header */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: "50%",
                  background: getRoleColor(selectedChar.role),
                  opacity: 0.3,
                  border: `2px solid ${getRoleColor(selectedChar.role)}`,
                }}
              />
              <div>
                <div style={{ fontSize: 16, fontWeight: 600, color: "#ece6d2" }}>
                  {selectedChar.name}
                </div>
                <div style={{ fontSize: 12, color: getRoleColor(selectedChar.role) }}>
                  {selectedChar.role}
                </div>
              </div>
            </div>

            {/* Details */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {selectedChar.age && (
                <InfoRow label="年龄" value={selectedChar.age} />
              )}
              {selectedChar.gender && (
                <InfoRow label="性别" value={selectedChar.gender} />
              )}
              {selectedChar.personality && (
                <InfoRow label="性格" value={selectedChar.personality} />
              )}
              {selectedChar.occupation && (
                <InfoRow label="职业" value={selectedChar.occupation} />
              )}
              {selectedChar.motivation && (
                <InfoRow label="动机" value={selectedChar.motivation} />
              )}
              {selectedChar.background && (
                <InfoRow label="背景" value={selectedChar.background} />
              )}
              {selectedChar.relationships && (
                <InfoRow label="关系" value={selectedChar.relationships} />
              )}
              {selectedChar.characterArc && (
                <InfoRow label="成长线" value={selectedChar.characterArc} />
              )}
            </div>

            {/* Connected characters */}
            {connectedIds.size > 0 && (
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid rgba(197,164,93,0.12)" }}>
                <div style={{ fontSize: 11, color: "rgba(236,230,210,0.5)", marginBottom: 6 }}>
                  关联角色 ({connectedIds.size})
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {characters
                    .filter((c) => connectedIds.has(c.id))
                    .map((c) => (
                      <button
                        key={c.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(c.id);
                        }}
                        style={{
                          padding: "3px 10px",
                          borderRadius: 12,
                          background: "rgba(197,164,93,0.1)",
                          border: `1px solid ${getRoleColor(c.role)}40`,
                          color: getRoleColor(c.role),
                          fontSize: 12,
                          cursor: "pointer",
                        }}
                      >
                        {c.name}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Empty state */}
        {characters.length === 0 && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              color: "rgba(236,230,210,0.4)",
              gap: 12,
            }}
          >
            <Users size={48} />
            <span style={{ fontSize: 15 }}>暂无角色数据</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ==================== Sub-components ====================

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: "rgba(236,230,210,0.45)", marginBottom: 2 }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "rgba(236,230,210,0.85)",
          lineHeight: 1.5,
          maxHeight: 80,
          overflowY: "auto",
        }}
      >
        {value}
      </div>
    </div>
  );
}
