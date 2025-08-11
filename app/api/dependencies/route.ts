import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type PostBody = { taskId?: number; dependsOnId?: number };

async function hasPath(fromId: number, toId: number): Promise<boolean> {
  // DFS using current edges
  const edges = await prisma.taskDependency.findMany({
    select: { taskId: true, dependsOnId: true },
  });
  const adj = new Map<number, number[]>();
  for (const e of edges) {
    // edge: dependsOnId -> taskId
    if (!adj.has(e.dependsOnId)) adj.set(e.dependsOnId, []);
    adj.get(e.dependsOnId)!.push(e.taskId);
  }
  const stack = [fromId];
  const seen = new Set<number>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === toId) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const nxt of adj.get(n) ?? []) stack.push(nxt);
  }
  return false;
}

// POST /api/dependencies  { taskId, dependsOnId }
export async function POST(req: Request) {
  try {
    const { taskId, dependsOnId } = (await req.json()) as PostBody;
    if (!taskId || !dependsOnId) {
      return NextResponse.json({ error: "taskId and dependsOnId are required" }, { status: 400 });
    }
    if (taskId === dependsOnId) {
      return NextResponse.json({ error: "A task cannot depend on itself" }, { status: 400 });
    }

    // Ensure both tasks exist
    const [t1, t2] = await Promise.all([
      prisma.todo.findUnique({ where: { id: taskId } }),
      prisma.todo.findUnique({ where: { id: dependsOnId } }),
    ]);
    if (!t1 || !t2) {
      return NextResponse.json({ error: "Task(s) not found" }, { status: 404 });
    }

    if (await hasPath(taskId, dependsOnId)) {
      return NextResponse.json({ error: "Adding this dependency would create a cycle" }, { status: 400 });
    }

    // Upsert-like: ignore if already exists
    await prisma.taskDependency.upsert({
      where: { taskId_dependsOnId: { taskId, dependsOnId } },
      update: {},
      create: { taskId, dependsOnId },
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: "Failed to add dependency" }, { status: 500 });
  }
}


export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const taskId = Number(searchParams.get("taskId"));
    const dependsOnId = Number(searchParams.get("dependsOnId"));
    if (!taskId || !dependsOnId) {
      return NextResponse.json({ error: "taskId and dependsOnId are required" }, { status: 400 });
    }

    await prisma.taskDependency.delete({
      where: { taskId_dependsOnId: { taskId, dependsOnId } },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to remove dependency" }, { status: 500 });
  }
}
