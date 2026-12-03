import React, { useMemo } from "react";

function layoutTree(root, nodeSpacingX = 86, levelHeightY = 92) {
  if (!root) return { nodes: [], edges: [], width: 640, height: 320 };

  let nextLeafX = 0;
  const positions = new Map();

  function assignX(node, depth) {
    const children = node.children || [];
    if (children.length === 0) {
      const x = nextLeafX * nodeSpacingX;
      nextLeafX += 1;
      positions.set(node.id, { x, y: depth * levelHeightY, node, depth });
      return x;
    }
    const childXs = children.map((child) => assignX(child, depth + 1));
    const avgX = (childXs[0] + childXs[childXs.length - 1]) / 2;
    positions.set(node.id, { x: avgX, y: depth * levelHeightY, node, depth });
    return avgX;
  }

  assignX(root, 0);

  const allNodes = Array.from(positions.values());
  const minX = Math.min(...allNodes.map((n) => n.x));
  const maxX = Math.max(...allNodes.map((n) => n.x));
  const maxY = Math.max(...allNodes.map((n) => n.y));

  const padX = 64;
  const padY = 44;
  const offsetX = padX - minX;

  const nodes = allNodes.map((item) => ({
    ...item,
    x: item.x + offsetX,
    y: item.y + padY,
  }));

  const posById = new Map(nodes.map((n) => [n.node.id, n]));
  const edges = [];
  for (const item of nodes) {
    for (const child of item.node.children || []) {
      const target = posById.get(child.id);
      if (target) {
        edges.push({ from: item, to: target });
      }
    }
  }

  return {
    nodes,
    edges,
    width: Math.max(660, maxX - minX + padX * 2),
    height: Math.max(290, maxY + padY * 2 + 26),
  };
}

export default function TrieTreeSvg({
  tree,
  activeStepPrefix = null,
  selectedNodeId = null,
  onSelectNode,
}) {
  const layout = useMemo(() => layoutTree(tree), [tree]);

  if (!tree) {
    return (
      <div style={{ padding: "36px", textAlign: "center", color: "var(--text-muted)" }}>
        No Trie structure to display.
      </div>
    );
  }

  const isHighlightedPrefix = (node) => {
    if (!node.on_path) return false;
    if (activeStepPrefix === null) return true;
    return node.prefix.length <= activeStepPrefix.length;
  };

  return (
    <div
      style={{
        width: "100%",
        overflowX: "auto",
        background: "#090e1a",
        borderRadius: "8px",
        border: "1px solid var(--border-hairline)",
        padding: "8px",
      }}
    >
      <svg
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        style={{ display: "block", margin: "0 auto" }}
      >
        {/* Edges */}
        {layout.edges.map(({ from, to }) => {
          const active = isHighlightedPrefix(from.node) && isHighlightedPrefix(to.node);
          const midX = (from.x + to.x) / 2;
          const midY = (from.y + to.y) / 2;
          return (
            <g key={`${from.node.id}->${to.node.id}`}>
              <line
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={active ? "#06b6d4" : "rgba(148, 163, 184, 0.2)"}
                strokeWidth={active ? 2.2 : 1.25}
              />
              <rect
                x={midX - 10}
                y={midY - 9}
                width={20}
                height={18}
                rx={4}
                fill="#0c1220"
                stroke={active ? "#06b6d4" : "rgba(148, 163, 184, 0.24)"}
                strokeWidth={1}
              />
              <text
                x={midX}
                y={midY + 4}
                textAnchor="middle"
                fill={active ? "#67e8f9" : "#94a3b8"}
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                {to.node.char}
              </text>
            </g>
          );
        })}

        {/* Nodes */}
        {layout.nodes.map(({ x, y, node }) => {
          const active = isHighlightedPrefix(node);
          const isCurrentTarget =
            activeStepPrefix !== null
              ? node.prefix === activeStepPrefix && active
              : node.is_target;
          const isSelected = selectedNodeId === node.id;
          const isTerminal = Boolean(node.is_end);
          const radius = node.prefix === "" ? 23 : 19;

          let fill = "#111827";
          let stroke = "rgba(148, 163, 184, 0.35)";
          if (active) {
            fill = isCurrentTarget ? "#0284c7" : "#172554";
            stroke = "#38bdf8";
          }
          if (isSelected) {
            stroke = "#f59e0b";
          }

          return (
            <g
              key={node.id}
              style={{ cursor: "pointer" }}
              onClick={() => onSelectNode && onSelectNode(node)}
            >
              {isTerminal && (
                <circle
                  cx={x}
                  cy={y}
                  r={radius + 4}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth={1.75}
                  strokeDasharray={active ? "none" : "3 3"}
                />
              )}
              <circle
                cx={x}
                cy={y}
                r={radius}
                fill={fill}
                stroke={stroke}
                strokeWidth={isCurrentTarget || isSelected ? 2.4 : 1.5}
              />
              <text
                x={x}
                y={y + 4}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize={node.prefix === "" ? "10" : "12.5"}
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {node.prefix === "" ? "ROOT" : node.char}
              </text>

              {isTerminal && (
                <text
                  x={x}
                  y={y + radius + 16}
                  textAnchor="middle"
                  fill="#34d399"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {node.word}
                </text>
              )}
              {!isTerminal && node.total_children > (node.children?.length || 0) && (
                <text
                  x={x}
                  y={y + radius + 14}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="10"
                >
                  +{node.total_children - node.children.length} branches
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
