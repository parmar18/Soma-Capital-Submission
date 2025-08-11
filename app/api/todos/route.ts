import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/** -------- PEXELS (Part 2) -------- */
async function fetchPexelsImage(query: string): Promise<string | null> {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return null;

  const url = new URL('https://api.pexels.com/v1/search');
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', '1');
  url.searchParams.set('orientation', 'landscape');

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: key },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    const photo = data?.photos?.[0];
    return photo?.src?.large || photo?.src?.medium || null;
  } catch {
    return null;
  }
}

/** -------- Critical Path / Earliest Start (Part 3) --------*/
function analyze(
  todos: Array<{ id: number; durationHours: number }>,
  edges: Array<{ taskId: number; dependsOnId: number }>
) {
  const V = new Map<number, { id: number; dur: number }>();
  todos.forEach(t => V.set(t.id, { id: t.id, dur: t.durationHours }));

  const adj = new Map<number, number[]>();
  const indeg = new Map<number, number>();
  for (const { taskId, dependsOnId } of edges) {
    if (!adj.has(dependsOnId)) adj.set(dependsOnId, []);
    adj.get(dependsOnId)!.push(taskId);
    indeg.set(taskId, (indeg.get(taskId) ?? 0) + 1);
    if (!indeg.has(dependsOnId)) indeg.set(dependsOnId, indeg.get(dependsOnId) ?? 0);
  }
  for (const id of V.keys()) if (!indeg.has(id)) indeg.set(id, 0);

  // Kahn topo
  const q: number[] = [];
  for (const [id, d] of indeg) if (d === 0) q.push(id);
  const topo: number[] = [];
  while (q.length) {
    const u = q.shift()!;
    topo.push(u);
    for (const v of adj.get(u) ?? []) {
      indeg.set(v, (indeg.get(v) ?? 0) - 1);
      if ((indeg.get(v) ?? 0) === 0) q.push(v);
    }
  }

  const ES = new Map<number, number>(); // earliest start
  const EF = new Map<number, number>(); // earliest finish
  const parent = new Map<number, number | null>(); // for critical path backtrack

  for (const id of topo) {
    let es = 0;
    let bestParent: number | null = null;
    const preds = edges.filter(e => e.taskId === id).map(e => e.dependsOnId);
    for (const p of preds) {
      const fin = EF.get(p) ?? 0;
      if (fin > es) {
        es = fin;
        bestParent = p;
      }
    }
    ES.set(id, es);
    EF.set(id, es + (V.get(id)?.dur ?? 0));
    parent.set(id, bestParent);
  }

  let end: number | null = null;
  let maxEF = -Infinity;
  for (const [id, v] of EF) if (v > maxEF) { maxEF = v; end = id; }

  const critical = new Set<number>();
  while (end != null) {
    critical.add(end);
    end = parent.get(end) ?? null;
  }

  return { ES, EF, critical };
}

/** -------- GET: return enriched todos (Parts 1–3) -------- */
export async function GET() {
  try {
    const [todos, deps] = await Promise.all([
      prisma.todo.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          createdAt: true,
          dueDate: true,
          imageUrl: true,
          durationHours: true,
        },
      }),
      prisma.taskDependency.findMany({
        select: { taskId: true, dependsOnId: true },
      }),
    ]);

    const { ES, EF, critical } = analyze(
      todos.map(t => ({ id: t.id, durationHours: t.durationHours })),
      deps
    );

    const t0 = Date.now();
    const hour = 3600_000;

    const dependsOnMap = new Map<number, number[]>();
    for (const d of deps) {
      if (!dependsOnMap.has(d.taskId)) dependsOnMap.set(d.taskId, []);
      dependsOnMap.get(d.taskId)!.push(d.dependsOnId);
    }

    const enriched = todos.map(t => {
      const esH = ES.get(t.id) ?? 0;
      const efH = EF.get(t.id) ?? t.durationHours;
      return {
        ...t,
        dependsOnIds: dependsOnMap.get(t.id) ?? [],
        earliestStart: new Date(t0 + esH * hour).toISOString(),
        earliestFinish: new Date(t0 + efH * hour).toISOString(),
        isCritical: critical.has(t.id),
      };
    });

    return NextResponse.json(enriched);
  } catch (error) {
    return NextResponse.json({ error: 'Error fetching todos' }, { status: 500 });
  }
}

/** -------- POST: create todo (Parts 1–2) -------- */
export async function POST(request: Request) {
  try {
    const { title, dueDate } = (await request.json()) as {
      title?: string;
      dueDate?: string | null;
    };

    if (!title || title.trim() === '') {
      return NextResponse.json({ error: 'Title is required' }, { status: 400 });
    }

    const parsedDue = dueDate ? new Date(dueDate) : null;

    // Pexels image (best-effort)
    const fetchedImage = await fetchPexelsImage(title.trim());
    const imageUrl: string | null = fetchedImage ?? null;

    const todo = await prisma.todo.create({
      data: {
        title: title.trim(),
        dueDate: parsedDue,
        imageUrl,
        // durationHours defaults to 24;
      },
    });

    return NextResponse.json(todo, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: 'Error creating todo' }, { status: 500 });
  }
}
