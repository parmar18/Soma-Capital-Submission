"use client";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";

type TodoDTO = {
  id: number;
  title: string;
  createdAt: string;
  dueDate: string | null;
  imageUrl: string | null;
  durationHours: number;
  dependsOnIds: number[];
  earliestStart: string;
  earliestFinish: string;
  isCritical: boolean;
};

function TodoImage({ src, alt }: { src: string; alt: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative w-full h-40 overflow-hidden rounded-md">
      {!loaded && <div className="absolute inset-0 animate-pulse bg-gray-200" />}
      <Image
        src={src}
        alt={alt}
        fill
        sizes="(max-width: 768px) 100vw, 400px"
        onLoadingComplete={() => setLoaded(true)}
        className={`object-cover transition-opacity ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}

function formatDT(d?: string | null) {
  if (!d) return "";
  return new Date(d).toLocaleString();
}
const isOverdue = (d?: string | null) => !!d && new Date(d).getTime() < Date.now();

export default function Home() {
  const [newTodo, setNewTodo] = useState("");
  const [due, setDue] = useState<string>("");
  const [todos, setTodos] = useState<TodoDTO[]>([]);
  const [selDep, setSelDep] = useState<Record<number, number | "">>({});

  useEffect(() => {
    fetchTodos();
  }, []);

  async function fetchTodos() {
    const res = await fetch("/api/todos", { cache: "no-store" });
    const data: TodoDTO[] = await res.json();
    setTodos(data);
  }

  async function handleAddTodo() {
    if (!newTodo.trim()) return;
    const dueISO = due ? new Date(due).toISOString() : null;
    await fetch("/api/todos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTodo, dueDate: dueISO }),
    });
    setNewTodo("");
    setDue("");
    fetchTodos();
  }

  async function handleDeleteTodo(id: number) {
    await fetch(`/api/todos/${id}`, { method: "DELETE" });
    fetchTodos();
  }

  async function addDependency(taskId: number) {
    const dependsOnId = selDep[taskId];
    if (typeof dependsOnId !== "number") return;
    const res = await fetch("/api/dependencies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, dependsOnId }),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      alert(e?.error ?? "Failed to add dependency");
    }
    setSelDep((s) => ({ ...s, [taskId]: "" }));
    fetchTodos();
  }

  async function removeDependency(taskId: number, dependsOnId: number) {
    const url = `/api/dependencies?taskId=${taskId}&dependsOnId=${dependsOnId}`;
    await fetch(url, { method: "DELETE" });
    fetchTodos();
  }

  // Simple graph layout
  const graph = useMemo(() => {
    const byId = new Map<number, TodoDTO>(todos.map(t => [t.id, t]));
    const indeg = new Map<number, number>();
    todos.forEach(t => indeg.set(t.id, 0));
    todos.forEach(t => t.dependsOnIds.forEach(d => indeg.set(t.id, (indeg.get(t.id) ?? 0) + 1)));

    const q: number[] = [];
    indeg.forEach((d, id) => { if (d === 0) q.push(id); });
    const level = new Map<number, number>();
    q.forEach(id => level.set(id, 0));
    const adj = new Map<number, number[]>();
    todos.forEach(t => t.dependsOnIds.forEach(d => {
      if (!adj.has(d)) adj.set(d, []);
      adj.get(d)!.push(t.id);
    }));
    while (q.length) {
      const u = q.shift()!;
      for (const v of adj.get(u) ?? []) {
        const lv = Math.max(level.get(v) ?? 0, (level.get(u) ?? 0) + 1);
        level.set(v, lv);
        indeg.set(v, (indeg.get(v) ?? 0) - 1);
        if ((indeg.get(v) ?? 0) === 0) q.push(v);
      }
    }

    const layers: number[][] = [];
    todos.forEach(t => {
      const L = level.get(t.id) ?? 0;
      if (!layers[L]) layers[L] = [];
      layers[L].push(t.id);
    });

    const nodeW = 180, nodeH = 70, gapX = 90, gapY = 26, margin = 24;
    const positions = new Map<number, { x: number; y: number }>();
    layers.forEach((ids, L) => {
      ids.forEach((id, idx) => {
        positions.set(id, {
          x: margin + L * (nodeW + gapX),
          y: margin + idx * (nodeH + gapY),
        });
      });
    });

    const edges: Array<{ from: number; to: number }> = [];
    todos.forEach(t => t.dependsOnIds.forEach(d => edges.push({ from: d, to: t.id })));

    const width = (layers.length) * (nodeW + gapX) + margin * 2;
    const height = Math.max(...(layers.map(ids => ids.length * (nodeH + gapY) + margin * 2)), 220);

    return { positions, edges, width, height, nodeW, nodeH, byId };
  }, [todos]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-orange-500 to-red-500 flex flex-col items-center p-4">
      <div className="w-full max-w-4xl">
        <h1 className="text-4xl font-bold text-center text-white mb-8">Things To Do App</h1>

        {/* Create new task */}
        <div className="flex mb-6 gap-2">
          <input
            type="text"
            className="flex-grow p-3 rounded-full focus:outline-none text-gray-700"
            placeholder="Add a new todo"
            value={newTodo}
            onChange={(e) => setNewTodo(e.target.value)}
          />
          <input
            type="datetime-local"
            className="p-3 rounded-full focus:outline-none text-gray-700 bg-white"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
          <button
            onClick={handleAddTodo}
            className="bg-white text-indigo-600 px-4 py-3 rounded-full hover:bg-gray-100 transition duration-300"
          >
            Add
          </button>
        </div>

        {/* List */}
        <ul>
          {todos.map((todo) => (
            <li
              key={todo.id}
              className={`flex flex-col gap-2 bg-white bg-opacity-90 p-4 mb-4 rounded-lg shadow-lg border ${todo.isCritical ? "border-red-500" : "border-transparent"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-gray-800 font-medium">{todo.title}</span>
                  {todo.dueDate && (
                    <span className={`text-sm ${isOverdue(todo.dueDate) ? "text-red-600" : "text-gray-500"}`}>
                      Due: {formatDT(todo.dueDate)}
                    </span>
                  )}
                  <span className="text-sm text-gray-600">
                    Earliest start: <span className="font-semibold">{formatDT(todo.earliestStart)}</span>
                    {" · "}Finish: <span className="font-semibold">{formatDT(todo.earliestFinish)}</span>
                    {todo.isCritical && <span className="ml-2 inline-block rounded px-2 py-0.5 text-xs bg-red-100 text-red-700">Critical</span>}
                  </span>
                  {todo.dependsOnIds.length > 0 && (
                    <div className="text-xs text-gray-500">
                      Depends on: {todo.dependsOnIds.map(id => todos.find(t => t.id === id)?.title ?? id).join(", ")}
                    </div>
                  )}
                </div>

                <button
                  onClick={() => handleDeleteTodo(todo.id)}
                  className="text-red-500 hover:text-red-700 transition duration-300"
                  title="Delete task"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {todo.imageUrl && <TodoImage src={todo.imageUrl} alt={todo.title} />}

              {/* Add dependency control */}
              <div className="flex items-center gap-2">
                <select
                  className="border rounded px-2 py-1 text-sm"
                  value={selDep[todo.id] ?? ""}
                  onChange={(e) => setSelDep(s => ({ ...s, [todo.id]: e.target.value ? Number(e.target.value) : "" }))}
                >
                  <option value="">Add dependency…</option>
                  {todos
                    .filter(t => t.id !== todo.id && !todo.dependsOnIds.includes(t.id))
                    .map(t => (
                      <option key={t.id} value={t.id}>{t.title}</option>
                    ))}
                </select>
                <button
                  onClick={() => addDependency(todo.id)}
                  className="text-sm px-3 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-700"
                >
                  Add
                </button>
              </div>

              {/* Existing dependencies with remove buttons */}
              {todo.dependsOnIds.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {todo.dependsOnIds.map((id) => {
                    const t = todos.find(x => x.id === id);
                    return (
                      <span key={id} className="inline-flex items-center gap-1 text-xs bg-gray-100 rounded px-2 py-1">
                        {t?.title ?? id}
                        <button
                          className="text-red-500 hover:text-red-700"
                          onClick={() => removeDependency(todo.id, id)}
                          title="Remove dependency"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </li>
          ))}
        </ul>

        {/* Simple dependency graph */}
        <div className="bg-white rounded-lg shadow-lg p-3 mt-8 overflow-auto">
          <h2 className="font-semibold mb-2">Dependency Graph</h2>
          <svg width={graph.width} height={graph.height}>
            {/* Edges */}
            {graph.edges.map((e, i) => {
              const p1 = graph.positions.get(e.from)!;
              const p2 = graph.positions.get(e.to)!;
              const x1 = p1.x + graph.nodeW;
              const y1 = p1.y + 35;
              const x2 = p2.x;
              const y2 = p2.y + 35;
              return (
                <g key={i}>
                  <path d={`M ${x1} ${y1} C ${(x1+x2)/2} ${y1}, ${(x1+x2)/2} ${y2}, ${x2} ${y2}`} stroke="#9CA3AF" fill="transparent" />
                  <polygon points={`${x2},${y2} ${x2-6},${y2-4} ${x2-6},${y2+4}`} fill="#9CA3AF" />
                </g>
              );
            })}

            {/* Nodes */}
            {[...graph.positions.entries()].map(([id, pos]) => {
              const t = graph.byId.get(id)!;
              const isCrit = t.isCritical;
              return (
                <g key={id}>
                  <rect
                    x={pos.x}
                    y={pos.y}
                    width={graph.nodeW}
                    height={graph.nodeH}
                    rx={10}
                    ry={10}
                    fill={isCrit ? "#FEE2E2" : "#F3F4F6"}
                    stroke={isCrit ? "#EF4444" : "#9CA3AF"}
                  />
                  <text x={pos.x + 10} y={pos.y + 22} fontSize="12" fill="#111827">{t.title}</text>
                  <text x={pos.x + 10} y={pos.y + 40} fontSize="10" fill="#374151">
                    ES {new Date(t.earliestStart).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
}
