import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Trash2, Save, PlusCircle, History, ChevronUp, ChevronDown, Layers, LibraryBig, Trophy, Copy, Search, ArrowLeftRight } from "lucide-react";
import { toast } from "sonner";
import { useState, useCallback, useEffect, useRef } from "react";
import { format, addDays, startOfWeek, endOfWeek, subMonths } from "date-fns";
import { es } from "date-fns/locale";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { UndoEntry } from "@/pages/CalendarPage";

// Formatea segundos a "1min 30s" / "2min" / "45s" (resumen aeróbico)
const fmtSeg = (v: number) => v >= 60 ? (v % 60 === 0 ? `${v / 60}min` : `${Math.floor(v / 60)}min ${v % 60}s`) : `${v}s`;
// Formatea metros a "5km" / "5km 200m" / "500m"
const fmtMetros = (v: number) => v >= 1000 ? (v % 1000 === 0 ? `${v / 1000}km` : `${Math.floor(v / 1000)}km ${v % 1000}m`) : `${v}m`;


interface RoutineDetailViewProps {
  routineId?: string;
  routineName: string;
  totalDays: number;
  editable?: boolean;
  assignedWorkoutId?: string;
  clientId?: string;
  initialDay?: number;
  onUndo?: (entry: UndoEntry) => void;
}

export default function RoutineDetailView({ routineId = "", routineName, totalDays, editable = false, assignedWorkoutId, clientId, initialDay = 1, onUndo }: RoutineDetailViewProps) {
  const queryClient = useQueryClient();
  // Cuando hay un workout asignado con día específico, ese día es fijo
  const isFixedDay = !!assignedWorkoutId;
  const [selectedDay, setSelectedDay] = useState(initialDay);
  const [addExOpen, setAddExOpen] = useState(false);
  const [addExBlock, setAddExBlock] = useState(1);
  const [selectedExercises, setSelectedExercises] = useState<Set<string>>(new Set());
  // Reemplazar un ejercicio existente: guarda la fila a cambiar; abre el mismo box
  const [replaceTarget, setReplaceTarget] = useState<any | null>(null);

  const [sets, setSets] = useState("3");
  const [reps, setReps] = useState("10");
  const [weight, setWeight] = useState("");

  // Filtros del buscador
  const [filterCategory, setFilterCategory] = useState("");
  const [filterSearch, setFilterSearch] = useState("");

  const [createExOpen, setCreateExOpen] = useState(false);
  const [newExName, setNewExName] = useState("");
  const [newExCategoryId, setNewExCategoryId] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSets, setEditSets] = useState("");
  const [editReps, setEditReps] = useState("");
  const [editWeight, setEditWeight] = useState("");
  const [editUnit, setEditUnit] = useState("kg");
  const [editDistance, setEditDistance] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editBlock, setEditBlock] = useState<number>(1);
  // Campos aeróbicos del editor
  const [editDuration, setEditDuration] = useState("");   // Tiempo (seg)
  const [editMetros, setEditMetros] = useState("");        // Metros (m) — aeróbico
  const [editTiempoMin, setEditTiempoMin] = useState("");  // Tiempo: parte de minutos (editDuration = segundos)
  const [editKm, setEditKm] = useState("");                // Distancia: parte de km (editMetros = metros)
  const [editPct, setEditPct] = useState("");              // % del RM para autocargar el peso




  const [editDistanceM, setEditDistanceM] = useState("");  // Distancia (m)
  const [editMicro, setEditMicro] = useState("");          // Micro pausa (seg)
  const [editMacro, setEditMacro] = useState("");          // Macro pausa (seg)
  // Tipo del día (fuerza/aeróbico); si es null se deriva de los ejercicios del día
  const [dayTypeSel, setDayTypeSel] = useState<string | null>(null);

  // Historial por ejercicio
  const [historyExerciseId, setHistoryExerciseId] = useState<string | null>(null);

  // Insertar bloque desde biblioteca
  const [insertBlockOpen, setInsertBlockOpen] = useState(false);

  // Guardar bloque en biblioteca
  const [savingBlockNum, setSavingBlockNum] = useState<number | null>(null);
  const [saveBlockName, setSaveBlockName] = useState("");

  // Copiar bloque directo a otro alumno (sin pasar por la biblioteca)
  const [copyBlockNum, setCopyBlockNum] = useState<number | null>(null);
  const [copyBlockClient, setCopyBlockClient] = useState("");
  const [copyBlockClientName, setCopyBlockClientName] = useState("");
  const [copyBlockClientSearch, setCopyBlockClientSearch] = useState("");
  const [copyBlockDate, setCopyBlockDate] = useState("");

  // Series progresivas (set_groups)
  const [editingGroupsId, setEditingGroupsId] = useState<string | null>(null);
  const [editingGroups, setEditingGroups] = useState<{ sets: string; reps: string; weight: string }[]>([]);

  // Peso máximo histórico por ejercicio
  const [maxWeights, setMaxWeights] = useState<Record<string, number | null | "loading">>({});

  const fetchMaxWeight = async (exerciseId: string) => {
    // Toggle off if already shown
    if (maxWeights[exerciseId] !== undefined && maxWeights[exerciseId] !== "loading") {
      setMaxWeights(prev => { const n = { ...prev }; delete n[exerciseId]; return n; });
      return;
    }
    setMaxWeights(prev => ({ ...prev, [exerciseId]: "loading" }));
    try {
      // Step 1: get all workout IDs for this client
      const { data: workouts } = await supabase
        .from("assigned_workouts")
        .select("id")
        .eq("client_id", clientId!);
      const ids = workouts?.map((w: any) => w.id) ?? [];
      if (!ids.length) { setMaxWeights(prev => ({ ...prev, [exerciseId]: null })); return; }
      // Step 2: get max weight for this exercise in those workouts
      const { data: logs } = await supabase
        .from("workout_logs")
        .select("weight_used")
        .eq("exercise_id", exerciseId)
        .in("assigned_workout_id", ids)
        .not("weight_used", "is", null)
        .order("weight_used", { ascending: false })
        .limit(1);
      setMaxWeights(prev => ({ ...prev, [exerciseId]: logs?.[0]?.weight_used ?? null }));
    } catch {
      setMaxWeights(prev => ({ ...prev, [exerciseId]: null }));
    }
  };

  const isOverrideMode = !!assignedWorkoutId;

  const { data: baseExercises } = useQuery({
    queryKey: ["routine-exercises", routineId],
    enabled: !!routineId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("routine_exercises")
        .select("*, exercises(name, muscle_group)")
        .eq("routine_id", routineId)
        .order("day_number")
        .order("block_number")
        .order("order_index");
      if (error) throw error;
      return data;
    },
  });

  const { data: overrideExercises } = useQuery({
    queryKey: ["assigned-workout-exercises", assignedWorkoutId],
    enabled: isOverrideMode,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("assigned_workout_exercises")
        .select("*, exercises(name, muscle_group)")
        .eq("assigned_workout_id", assignedWorkoutId!)
        .order("day_number")
        .order("block_number")
        .order("order_index");
      if (error) throw error;
      return data;
    },
  });

  const hasOverrides = isOverrideMode && overrideExercises && overrideExercises.length > 0;
  const routineExercises = hasOverrides ? overrideExercises : baseExercises;

  // Tipo del día (fuerza/aeróbico) — se calcula temprano para poder filtrar el picker por tipo
  const _currentDayEx = routineExercises?.filter((re: any) => re.day_number === selectedDay) ?? [];
  const dayType = dayTypeSel ?? ((_currentDayEx[0]?.workout_type as string) ?? "strength");
  const isAerobic = dayType === "aerobic";
  // Categorías del tipo del día (fuerza/aeróbico) — se calcula abajo tras cargar `categories`

  const ensureOverrides = useCallback(async () => {
    if (!isOverrideMode || hasOverrides) return;
    if (!routineId || !baseExercises?.length) return;

    const rows = baseExercises.map((re: any) => ({
      assigned_workout_id: assignedWorkoutId!,
      exercise_id: re.exercise_id,
      sets: re.sets,
      reps: re.reps,
      weight: re.weight,
      unit: re.unit ?? 'kg',
      order_index: re.order_index,
      block_number: re.block_number,
      day_number: re.day_number,
      rest_seconds: re.rest_seconds,
    }));

    const { error } = await supabase.from("assigned_workout_exercises").insert(rows);
    if (error) throw error;

    await queryClient.invalidateQueries({ queryKey: ["assigned-workout-exercises", assignedWorkoutId] });
  }, [isOverrideMode, hasOverrides, baseExercises, assignedWorkoutId, queryClient]);

  // Historial de las últimas 3 sesiones del ejercicio seleccionado
  const { data: exerciseHistory, isFetching: historyFetching } = useQuery({
    queryKey: ["exercise-history", clientId, historyExerciseId],
    enabled: !!clientId && !!historyExerciseId,
    queryFn: async () => {
      const excludeId = assignedWorkoutId ?? "00000000-0000-0000-0000-000000000000";
      // Últimos 30 workouts del cliente (excluyendo el actual)
      const { data: clientWorkouts } = await supabase
        .from("assigned_workouts")
        .select("id, workout_date")
        .eq("client_id", clientId!)
        .neq("id", excludeId)
        .order("workout_date", { ascending: false })
        .limit(30);
      if (!clientWorkouts?.length) return [];

      const workoutIds = clientWorkouts.map(w => w.id);
      const { data: logs } = await supabase
        .from("workout_logs")
        .select("assigned_workout_id, set_number, reps_done, weight_used, distance_done, duration_done")
        .in("assigned_workout_id", workoutIds)
        .eq("exercise_id", historyExerciseId!)
        .eq("completed", true)
        .order("set_number");
      if (!logs?.length) return [];

      const workoutMap = new Map(clientWorkouts.map(w => [w.id, w.workout_date]));
      const byWorkout = new Map<string, { date: string; logs: any[] }>();
      for (const log of logs) {
        const wId = log.assigned_workout_id;
        if (!byWorkout.has(wId)) byWorkout.set(wId, { date: workoutMap.get(wId) ?? "", logs: [] });
        byWorkout.get(wId)!.logs.push(log);
      }
      return Array.from(byWorkout.values())
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 3);
    },
  });

  const { data: exercises } = useQuery({
    queryKey: ["exercises"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("exercises")
        .select("*, exercise_categories(name)")
        .order("name");
      if (error) throw error;
      return data;
    },
    enabled: editable,
  });

  const { data: categories } = useQuery({
    queryKey: ["exercise-categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("exercise_categories").select("*").order("name");
      if (error) throw error;
      return data;
    },
    enabled: editable,
  });

  // Uso reciente del alumno (últimos 3 meses): exercise_id -> fecha más reciente.
  // Alimenta las sugerencias del botón "Cambiar" (últimos de la misma categoría).
  const { data: recentUsage } = useQuery({
    queryKey: ["cambiar-recent", clientId],
    enabled: editable && !!clientId,
    queryFn: async () => {
      const since = format(subMonths(new Date(), 3), "yyyy-MM-dd");
      const { data, error } = await supabase
        .from("workout_logs")
        .select("exercise_id, assigned_workouts!inner(workout_date, client_id)")
        .eq("assigned_workouts.client_id", clientId!)
        .gte("assigned_workouts.workout_date", since);
      if (error) throw error;
      const latest = new Map<string, string>();
      for (const r of (data ?? []) as any[]) {
        const d = r.assigned_workouts?.workout_date;
        if (!d) continue;
        const prev = latest.get(r.exercise_id);
        if (!prev || d > prev) latest.set(r.exercise_id, d);
      }
      return latest;
    },
  });

  // Ejercicios planificados para el alumno en TODA la semana del entrenamiento
  // (todos los días, resolviendo overrides + rutina base). Se excluyen de las
  // sugerencias para no repetir el mismo ejercicio en otro día de la semana.
  const { data: weekExerciseIds } = useQuery({
    queryKey: ["cambiar-week", assignedWorkoutId, clientId],
    enabled: editable && !!clientId && !!assignedWorkoutId,
    queryFn: async () => {
      const set = new Set<string>();
      const { data: cur } = await supabase.from("assigned_workouts").select("workout_date").eq("id", assignedWorkoutId!).single();
      if (!cur) return set;
      const d = new Date((cur as any).workout_date + "T12:00:00");
      const start = format(startOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");
      const end = format(endOfWeek(d, { weekStartsOn: 1 }), "yyyy-MM-dd");
      const { data: ws } = await supabase
        .from("assigned_workouts").select("id, routine_id, day_number")
        .eq("client_id", clientId!).gte("workout_date", start).lte("workout_date", end);
      if (!ws?.length) return set;
      const ids = ws.map((w: any) => w.id);
      const { data: ov } = await supabase
        .from("assigned_workout_exercises").select("assigned_workout_id, exercise_id").in("assigned_workout_id", ids);
      const withOv = new Set((ov ?? []).map((o: any) => o.assigned_workout_id));
      for (const o of (ov ?? []) as any[]) set.add(o.exercise_id);
      const missing = ws.filter((w: any) => !withOv.has(w.id) && w.routine_id);
      const routineIds = [...new Set(missing.map((w: any) => w.routine_id))];
      if (routineIds.length) {
        const { data: base } = await supabase
          .from("routine_exercises").select("routine_id, day_number, exercise_id").in("routine_id", routineIds as string[]);
        for (const w of missing as any[]) {
          for (const b of (base ?? []) as any[]) {
            if (b.routine_id === w.routine_id && (b.day_number ?? 1) === (w.day_number ?? 1)) set.add(b.exercise_id);
          }
        }
      }
      return set;
    },
  });

  // RM (peso maximo) mas reciente del alumno por ejercicio, para planificar por %
  const { data: clientMaxWeights } = useQuery({
    queryKey: ["client-max-weights", clientId],
    enabled: editable && !!clientId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("max_weight_tests").select("exercise_id, value, test_date")
        .eq("client_id", clientId).order("test_date", { ascending: false });
      if (error) throw error;
      const map = new Map<string, number>();
      for (const r of (data ?? []) as any[]) if (!map.has(r.exercise_id)) map.set(r.exercise_id, Number(r.value));
      return map;
    },
  });

  const invalidateKey = isOverrideMode
    ? ["assigned-workout-exercises", assignedWorkoutId]
    : ["routine-exercises", routineId];

  // Categorías del tipo del día (en un día aeróbico no aparecen las categorías de fuerza)
  const dayCategories = categories?.filter(c => (((c as any).type as string) ?? "strength") === dayType) ?? [];

  // Sugerencias para "Cambiar": ejercicios de la MISMA categoría que el alumno
  // hizo en los últimos 3 meses, del más reciente al más viejo.
  const replaceCat = replaceTarget
    ? ((exercises?.find(e => e.id === replaceTarget.exercise_id) as any)?.category_id ?? null)
    : null;
  // Tipo del ejercicio que se está cambiando (no el del día, que puede ser mixto)
  const replaceType = replaceTarget
    ? (((exercises?.find(e => e.id === replaceTarget.exercise_id) as any)?.type as string) ?? replaceTarget.workout_type ?? "strength")
    : "strength";
  // Ejercicios ya presentes esta semana (día actual + resto de la semana) para no repetir
  const inUseExerciseIds = new Set<string>([
    ...(_currentDayEx ?? []).map((re: any) => re.exercise_id),
    ...(weekExerciseIds ? [...weekExerciseIds] : []),
  ]);
  const changeSuggestions = (replaceTarget && recentUsage)
    ? [...recentUsage.entries()]
        .map(([exId, lastDate]) => ({ ex: exercises?.find(e => e.id === exId) as any, lastDate }))
        .filter(s => s.ex && !inUseExerciseIds.has(s.ex.id)
          && (s.ex.category_id ?? null) === replaceCat
          && (((s.ex.type as string) ?? "strength") === replaceType))
        .sort((a, b) => b.lastDate.localeCompare(a.lastDate))
        .slice(0, 5)
    : [];
  const fmtAgo = (d: string) => {
    const n = Math.round((Date.now() - new Date(d + "T12:00:00").getTime()) / 86400000);
    return n <= 0 ? "hoy" : n === 1 ? "ayer" : n < 30 ? `hace ${n} días` : format(new Date(d + "T12:00:00"), "d MMM", { locale: es });
  };

  // Filtrar ejercicios por tipo del día (fuerza/aeróbico), categoría y búsqueda
  const filteredExercises = exercises?.filter(ex => {
    const matchType = (((ex as any).type as string) ?? "strength") === (replaceTarget ? replaceType : dayType);
    const matchCategory = filterCategory
      ? (ex as any).category_id === filterCategory
      : true;
    const matchSearch = filterSearch
      ? ex.name.toLowerCase().includes(filterSearch.toLowerCase())
      : true;
    return matchType && matchCategory && matchSearch;
  }) ?? [];

  const addExercise = useMutation({
    mutationFn: async () => {
      if (isOverrideMode) await ensureOverrides();

      const currentExercises = isOverrideMode
        ? (await supabase.from("assigned_workout_exercises").select("*").eq("assigned_workout_id", assignedWorkoutId!)).data ?? []
        : routineExercises ?? [];

      const dayExercises = currentExercises.filter(
        (re: any) => re.day_number === selectedDay && re.block_number === addExBlock
      );

      const exerciseIds = Array.from(selectedExercises);
      const rows = exerciseIds.map((exId, i) => {
        const base: any = {
          exercise_id: exId,
          sets: null,
          reps: null,
          weight: null,
          workout_type: dayType, // hereda el tipo del día (fuerza/aeróbico)
          order_index: dayExercises.length + i,
          day_number: selectedDay,
          block_number: addExBlock,
        };
        if (isOverrideMode) {
          base.assigned_workout_id = assignedWorkoutId;
        } else {
          base.routine_id = routineId;
        }
        return base;
      });

      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      const { data: created, error } = await supabase.from(table).insert(rows).select("id");
      if (error) throw error;
      return { ids: created?.map((r: any) => r.id) ?? [], table };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      const count = selectedExercises.size;
      setSelectedExercises(new Set());
      setSets("3"); setReps("10"); setWeight("");
      setFilterCategory(""); setFilterSearch("");
      setAddExOpen(false);
      if (isOverrideMode && data?.ids.length) {
        onUndo?.({ type: "awe-add", label: "Agregar ejercicio", ids: data.ids });
      }
      toast.success(`${count} ejercicio${count > 1 ? "s" : ""} agregado${count > 1 ? "s" : ""}`);
    },
  });

  const deleteExercise = useMutation({
    mutationFn: async (id: string) => {
      if (isOverrideMode && !hasOverrides) {
        await ensureOverrides();
        queryClient.invalidateQueries({ queryKey: invalidateKey });
        toast.info("Datos clonados. Intentá de nuevo.");
        return null;
      }
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      // Capture row before deleting for undo
      const { data: row } = await supabase.from(table).select("*").eq("id", id).single();
      const { error } = await supabase.from(table).delete().eq("id", id);
      if (error) throw error;
      return { row, table };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      if (data?.row && isOverrideMode) {
        onUndo?.({ type: "awe-delete", label: "Eliminar ejercicio", row: data.row, table: data.table as any });
      }
    },
  });

  // Cambiar el ejercicio de una fila existente (conserva series/reps/peso/bloque).
  // En modo override, si todavía no hay overrides, se clonan y se matchea la fila.
  const replaceExercise = useMutation({
    mutationFn: async ({ re, newExId }: { re: any; newExId: string }) => {
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      if (isOverrideMode && !hasOverrides) {
        await ensureOverrides();
        const { data: cloned } = await supabase
          .from("assigned_workout_exercises")
          .select("id")
          .eq("assigned_workout_id", assignedWorkoutId!)
          .eq("exercise_id", re.exercise_id)
          .eq("day_number", re.day_number)
          .eq("block_number", re.block_number)
          .eq("order_index", re.order_index)
          .single();
        if (cloned) {
          const { error } = await supabase.from("assigned_workout_exercises").update({ exercise_id: newExId }).eq("id", cloned.id);
          if (error) throw error;
          return true;
        }
        queryClient.invalidateQueries({ queryKey: invalidateKey });
        toast.info("Datos clonados. Intentá de nuevo.");
        return false;
      }
      const { error } = await supabase.from(table).update({ exercise_id: newExId }).eq("id", re.id);
      if (error) throw error;
      return true;
    },
    onSuccess: (ok) => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      if (ok) {
        setReplaceTarget(null);
        setAddExOpen(false);
        setFilterCategory(""); setFilterSearch("");
        toast.success("Ejercicio cambiado");
      }
    },
    onError: () => toast.error("No se pudo cambiar el ejercicio"),
  });

  const updateExercise = useMutation({
    mutationFn: async ({ id, sets, reps, weight, unit, distance, notes, block, aerobic }: { id: string; sets: number; reps: number; weight: number | null; unit: string; distance: number | null; notes: string | null; block: number; aerobic?: { duration_seconds: number | null; distance_meters: number | null; micro_pause: number | null; macro_pause: number | null } }) => {
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      const payload: any = { sets, reps, weight, unit, distance, notes: notes || null, block_number: block };
      if (aerobic) Object.assign(payload, aerobic);
      if (isOverrideMode && !hasOverrides) {
        await ensureOverrides();
        const original = routineExercises?.find((re: any) => re.id === id);
        if (original) {
          const { data: cloned } = await supabase
            .from("assigned_workout_exercises")
            .select("id, sets, reps, weight, unit, distance, notes, block_number")
            .eq("assigned_workout_id", assignedWorkoutId!)
            .eq("exercise_id", original.exercise_id)
            .eq("day_number", original.day_number)
            .eq("block_number", original.block_number)
            .eq("order_index", original.order_index)
            .single();
          if (cloned) {
            const prev = { sets: cloned.sets, reps: cloned.reps, weight: cloned.weight, unit: cloned.unit, distance: (cloned as any).distance, notes: (cloned as any).notes, block_number: (cloned as any).block_number };
            const { error } = await supabase
              .from("assigned_workout_exercises")
              .update(payload)
              .eq("id", cloned.id);
            if (error) throw error;
            return { id: cloned.id, prev, table };
          }
        }
        queryClient.invalidateQueries({ queryKey: invalidateKey });
        toast.info("Datos clonados. Intentá de nuevo.");
        return null;
      }
      // Capture prev values before update
      const { data: current } = await supabase.from(table).select("sets, reps, weight, unit, distance, notes, block_number").eq("id", id).single();
      const { error } = await supabase.from(table).update(payload).eq("id", id);
      if (error) throw error;
      return { id, prev: current, table };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      setEditingId(null);
      if (data?.prev && isOverrideMode) {
        onUndo?.({ type: "awe-update", label: "Editar ejercicio", id: data.id, prev: data.prev, table: data.table as any });
      }
      toast.success("Actualizado");
    },
  });

  const moveExercise = useMutation({
    mutationFn: async ({ idA, idB, orderA, orderB }: { idA: string; idB: string; orderA: number; orderB: number }) => {
      if (isOverrideMode && !hasOverrides) {
        await ensureOverrides();
        queryClient.invalidateQueries({ queryKey: invalidateKey });
        toast.info("Datos clonados. Intentá de nuevo.");
        return;
      }
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      // Swap usando valor temporal para evitar conflictos
      const tempOrder = -1;
      await supabase.from(table).update({ order_index: tempOrder }).eq("id", idA);
      await supabase.from(table).update({ order_index: orderA }).eq("id", idB);
      await supabase.from(table).update({ order_index: orderB }).eq("id", idA);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invalidateKey }),
    onError: () => toast.error("Error al mover el ejercicio"),
  });

  const moveBlock = useMutation({
    mutationFn: async ({ blockA, blockB }: { blockA: number; blockB: number }) => {
      if (isOverrideMode && !hasOverrides) {
        await ensureOverrides();
        queryClient.invalidateQueries({ queryKey: invalidateKey });
        toast.info("Datos clonados. Intentá de nuevo.");
        return;
      }
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      const idField = isOverrideMode ? "assigned_workout_id" : "routine_id";
      const idValue = isOverrideMode ? assignedWorkoutId! : routineId;

      // Usar número temporal (9999) para evitar conflictos de unicidad al hacer el swap
      const idsA = (routineExercises ?? [])
        .filter((re: any) => re.block_number === blockA && re.day_number === selectedDay)
        .map((re: any) => re.id);
      const idsB = (routineExercises ?? [])
        .filter((re: any) => re.block_number === blockB && re.day_number === selectedDay)
        .map((re: any) => re.id);

      const maxBlock = Math.max(...(routineExercises ?? []).map((re: any) => re.block_number ?? 1)) + 1;
      if (idsA.length) await supabase.from(table).update({ block_number: maxBlock }).in("id", idsA);
      if (idsB.length) await supabase.from(table).update({ block_number: blockA }).in("id", idsB);
      if (idsA.length) await supabase.from(table).update({ block_number: blockB }).in("id", idsA);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
    },
    onError: () => toast.error("Error al mover el bloque"),
  });

  const updateSetGroups = useMutation({
    mutationFn: async ({ id, groups, notes }: { id: string; groups: { sets: string; reps: string; weight: string }[]; notes?: string | null }) => {
      const parsed = groups.map(g => ({
        sets: parseInt(g.sets) || 1,
        reps: parseInt(g.reps) || 1,
        weight: g.weight ? parseFloat(g.weight) : null,
      }));
      const value = parsed.length ? parsed : null;

      if (isOverrideMode && !hasOverrides) {
        await ensureOverrides();
        const original = routineExercises?.find((re: any) => re.id === id);
        if (original) {
          const { data: cloned } = await supabase
            .from("assigned_workout_exercises")
            .select("id")
            .eq("assigned_workout_id", assignedWorkoutId!)
            .eq("exercise_id", original.exercise_id)
            .eq("day_number", original.day_number)
            .eq("block_number", original.block_number)
            .eq("order_index", original.order_index)
            .single();
          if (cloned) {
            const { error } = await supabase
              .from("assigned_workout_exercises")
              .update({ set_groups: value, notes: notes ?? null })
              .eq("id", cloned.id);
            if (error) throw error;
            return;
          }
        }
        queryClient.invalidateQueries({ queryKey: invalidateKey });
        toast.info("Datos clonados. Intentá de nuevo.");
        return;
      }
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      const { data: current } = await supabase.from(table).select("set_groups, notes").eq("id", id).single();
      const { error } = await supabase.from(table).update({ set_groups: value, notes: notes ?? null }).eq("id", id);
      if (error) throw error;
      return { id, prev: { set_groups: current?.set_groups ?? null, notes: (current as any)?.notes ?? null }, table };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      setEditingGroupsId(null);
      if (data?.prev && isOverrideMode) {
        onUndo?.({ type: "awe-update", label: "Editar series", id: data.id, prev: data.prev, table: data.table as any });
      }
      toast.success("Series guardadas");
    },
    onError: () => toast.error("Error al guardar series"),
  });

  const createExercise = useMutation({
    mutationFn: async () => {
      const catName = categories?.find(c => c.id === newExCategoryId)?.name ?? null;
      const { data, error } = await supabase.from("exercises").insert({
        name: newExName,
        category_id: newExCategoryId || null,
        muscle_group: catName,
        type: dayType, // el ejercicio nuevo hereda el tipo del día (fuerza/aeróbico)
      } as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      setCreateExOpen(false);
      setNewExName(""); setNewExCategoryId("");
      setSelectedExercises(prev => new Set([...prev, data.id]));
      toast.success("Ejercicio creado y seleccionado");
    },
  });

  const { data: savedBlocks } = useQuery({
    queryKey: ["workout-blocks"],
    enabled: insertBlockOpen,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("workout_blocks")
        .select("*, workout_block_exercises(*, exercises(name, muscle_group))")
        .order("name");
      if (error) throw error;
      return data;
    },
  });

  const insertBlock = useMutation({
    mutationFn: async (block: any) => {
      if (isOverrideMode) await ensureOverrides();
      const currentExercises = isOverrideMode
        ? (await supabase.from("assigned_workout_exercises").select("*").eq("assigned_workout_id", assignedWorkoutId!)).data ?? []
        : routineExercises ?? [];
      const dayExs = currentExercises.filter((re: any) => (re.day_number ?? 1) === selectedDay);
      const nextBlock = dayExs.length ? Math.max(...dayExs.map((re: any) => re.block_number ?? 1)) + 1 : 1;

      const sorted = [...(block.workout_block_exercises ?? [])].sort((a: any, b: any) => a.order_index - b.order_index);
      const rows = sorted.map((be: any, i: number) => {
        const base: any = {
          exercise_id: be.exercise_id,
          sets: be.sets ?? null,
          reps: be.reps ?? null,
          weight: be.weight ?? null,
          order_index: i,
          block_number: nextBlock,
          day_number: selectedDay,
        };
        if (isOverrideMode) base.assigned_workout_id = assignedWorkoutId;
        else base.routine_id = routineId;
        return base;
      });

      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      const { error } = await supabase.from(table).insert(rows);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: invalidateKey });
      setInsertBlockOpen(false);
      toast.success("Bloque insertado");
    },
    onError: () => toast.error("Error al insertar bloque"),
  });

  const saveBlockToLibrary = useMutation({
    mutationFn: async ({ blockNum, name }: { blockNum: number; name: string }) => {
      const blockExercises = (routineExercises ?? []).filter(
        (re: any) => (re.day_number ?? 1) === selectedDay && (re.block_number ?? 1) === blockNum
      );
      const { data: block, error: be } = await supabase
        .from("workout_blocks")
        .insert({ name: name.trim() })
        .select().single();
      if (be) throw be;
      if (blockExercises.length) {
        const rows = blockExercises
          .sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0))
          .map((re: any, i: number) => ({
            workout_block_id: block.id,
            exercise_id: re.exercise_id,
            sets: re.sets ?? null,
            reps: re.reps ?? null,
            weight: re.weight ?? null,
            unit: re.unit ?? "kg",
            order_index: i,
          }));
        const { error: ee } = await supabase.from("workout_block_exercises").insert(rows);
        if (ee) throw ee;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workout-blocks"] });
      setSavingBlockNum(null);
      setSaveBlockName("");
      toast.success("Bloque guardado en la biblioteca");
    },
    onError: () => toast.error("Error al guardar el bloque"),
  });

  // Alumnos destino para copiar un bloque directo (solo se cargan al abrir el diálogo)
  const { data: copyClients } = useQuery({
    queryKey: ["clients"],
    enabled: copyBlockNum !== null,
    queryFn: async () => {
      const { data } = await supabase.from("clients").select("id, name").order("name");
      return data ?? [];
    },
  });

  const copyBlockToClient = useMutation({
    mutationFn: async ({ blockNum, clientId, dateStr }: { blockNum: number; clientId: string; dateStr: string }) => {
      // Ejercicios del bloque origen
      const blockExercises = (routineExercises ?? []).filter(
        (re: any) => (re.day_number ?? 1) === selectedDay && (re.block_number ?? 1) === blockNum
      );
      if (!blockExercises.length) throw new Error("Bloque vacío");

      // Buscar o crear el entrenamiento del alumno destino en esa fecha
      const { data: existing } = await supabase
        .from("assigned_workouts")
        .select("id, day_number")
        .eq("client_id", clientId)
        .eq("workout_date", dateStr)
        .maybeSingle();

      let targetWorkoutId = existing?.id as string | undefined;
      const targetDay = existing?.day_number ?? 1;
      if (!targetWorkoutId) {
        const { data: nw, error } = await supabase
          .from("assigned_workouts")
          .insert({ client_id: clientId, workout_date: dateStr, day_number: 1 })
          .select().single();
        if (error) throw error;
        targetWorkoutId = nw.id;
      }

      // El bloque se agrega como uno NUEVO al final (no pisa lo que ya haya ese día)
      const { data: destEx } = await supabase
        .from("assigned_workout_exercises")
        .select("block_number")
        .eq("assigned_workout_id", targetWorkoutId);
      const nextBlock = destEx?.length ? Math.max(...destEx.map((e: any) => e.block_number ?? 1)) + 1 : 1;

      const rows = blockExercises
        .sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0))
        .map((re: any, i: number) => ({
          assigned_workout_id: targetWorkoutId,
          exercise_id: re.exercise_id,
          sets: re.sets,
          reps: re.reps,
          weight: re.weight,
          unit: re.unit ?? "kg",
          distance: re.distance ?? null,
          set_groups: re.set_groups ?? null,
          notes: re.notes ?? null,
          rest_seconds: re.rest_seconds ?? null,
          workout_type: re.workout_type ?? "strength",
          duration_seconds: re.duration_seconds ?? null,
          distance_meters: re.distance_meters ?? null,
          micro_pause: re.micro_pause ?? null,
          macro_pause: re.macro_pause ?? null,
          order_index: i,
          block_number: nextBlock,
          day_number: targetDay,
        }));
      const { error: ie } = await supabase.from("assigned_workout_exercises").insert(rows);
      if (ie) throw ie;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assigned-workouts"] });
      queryClient.invalidateQueries({ queryKey: ["assigned-workout-exercises"] });
      setCopyBlockNum(null); setCopyBlockClient(""); setCopyBlockClientName(""); setCopyBlockClientSearch(""); setCopyBlockDate("");
      toast.success("Bloque copiado al alumno");
    },
    onError: () => toast.error("Error al copiar el bloque"),
  });

  // Mensaje a nivel de la sesión (assigned_workouts.notes) — solo cuando es un día asignado
  const [sessionNote, setSessionNote] = useState("");
  const [noteSaved, setNoteSaved] = useState(true);
  const noteInit = useRef(false);

  const { data: sessionNoteData } = useQuery({
    queryKey: ["session-note", assignedWorkoutId],
    enabled: !!assignedWorkoutId,
    queryFn: async () => {
      const { data } = await supabase.from("assigned_workouts").select("coach_note").eq("id", assignedWorkoutId!).maybeSingle();
      return ((data as any)?.coach_note as string | null) ?? "";
    },
  });

  useEffect(() => {
    if (sessionNoteData !== undefined && !noteInit.current) {
      setSessionNote(sessionNoteData);
      noteInit.current = true;
    }
  }, [sessionNoteData]);

  const saveSessionNote = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("assigned_workouts")
        .update({ coach_note: sessionNote.trim() || null } as any)
        .eq("id", assignedWorkoutId!);
      if (error) throw error;
    },
    onSuccess: () => {
      setNoteSaved(true);
      queryClient.invalidateQueries({ queryKey: ["session-note", assignedWorkoutId] });
      queryClient.invalidateQueries({ queryKey: ["assigned-workouts"] });
      toast.success("Mensaje de la sesión guardado");
    },
    onError: () => toast.error("Error al guardar el mensaje"),
  });

  const dayExercises = routineExercises?.filter((re: any) => re.day_number === selectedDay) ?? [];
  const blocks = [...new Set(dayExercises.map((re: any) => re.block_number))].sort((a, b) => a - b);

  // Estimado del día para ejercicios aeróbicos: duración total (seg) y metros,
  // contando micro pausas (entre repeticiones) y macro pausas (entre series).
  const aeroEstimate = dayExercises.reduce((acc: { seconds: number; meters: number; any: boolean }, re: any) => {
    if (re.workout_type !== "aerobic") return acc;
    const S = re.sets ?? 0;
    const R = re.reps ?? 0;
    const T = re.duration_seconds ?? 0;   // tiempo por repetición (seg)
    const D = re.distance_meters ?? 0;    // metros por repetición
    const micro = re.micro_pause ?? 0;
    const macro = re.macro_pause ?? 0;
    const totalReps = S * R;
    const workSec = totalReps * T;
    const microSec = S * Math.max(0, R - 1) * micro;   // (R-1) micro pausas por serie
    const macroSec = Math.max(0, S - 1) * macro;        // (S-1) macro pausas en total
    acc.seconds += workSec + microSec + macroSec;
    acc.meters += totalReps * D;
    acc.any = true;
    return acc;
  }, { seconds: 0, meters: 0, any: false });
  const aeroMin = Math.round(aeroEstimate.seconds / 60);
  const aeroKm = aeroEstimate.meters / 1000;

  // (dayType / isAerobic se calculan más arriba, junto a routineExercises)
  useEffect(() => { setDayTypeSel(null); }, [selectedDay]);

  const setDayTypeMutation = useMutation({
    mutationFn: async (type: string) => {
      const table = isOverrideMode ? "assigned_workout_exercises" : "routine_exercises";
      let ids = dayExercises.map((e: any) => e.id);
      if (isOverrideMode && !hasOverrides && dayExercises.length) {
        await ensureOverrides();
        const { data } = await supabase
          .from("assigned_workout_exercises")
          .select("id")
          .eq("assigned_workout_id", assignedWorkoutId!)
          .eq("day_number", selectedDay);
        ids = (data ?? []).map((r: any) => r.id);
      }
      if (ids.length) {
        const { error } = await supabase.from(table).update({ workout_type: type } as any).in("id", ids);
        if (error) throw error;
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invalidateKey }),
    onError: () => toast.error("Error al cambiar el tipo de entrenamiento"),
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-2 gap-2">
        <p className="text-sm font-semibold text-foreground truncate">{routineName}</p>
        {editable && (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[9px] text-muted-foreground uppercase tracking-wide">Agregar</span>
            <div className="flex rounded-lg border border-border overflow-hidden">
              {([["strength", "Fuerza"], ["aerobic", "Aeróbico"]] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  title={`Agregar ejercicios de ${label.toLowerCase()} a este día`}
                  onClick={() => setDayTypeSel(val)}
                  className={`px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                    dayType === val ? (val === "aerobic" ? "bg-sky-500 text-white" : "bg-primary text-primary-foreground") : "bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {totalDays > 1 && (
        <div className="flex gap-1 mb-3">
          {Array.from({ length: totalDays }, (_, i) => i + 1).map(d => (
            <button
              key={d}
              onClick={() => { if (!isFixedDay) setSelectedDay(d); }}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                selectedDay === d
                  ? "bg-primary text-primary-foreground"
                  : isFixedDay
                    ? "bg-secondary/40 text-muted-foreground cursor-default opacity-40"
                    : "bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              Día {d}
            </button>
          ))}
          {isFixedDay && (
            <span className="text-[10px] text-muted-foreground self-center ml-1">
              (día asignado)
            </span>
          )}
        </div>
      )}

      {/* Mensaje de la sesión — para el alumno, sobre todo el entrenamiento del día */}
      {assignedWorkoutId && editable && (
        <div className="mb-3 bg-card border border-border rounded-lg p-3">
          <p className="text-[10px] font-bold text-primary uppercase tracking-wider mb-1.5">Mensaje de la sesión</p>
          <textarea
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-primary"
            rows={2}
            placeholder="Un mensaje para el alumno sobre esta sesión (ej: hoy bajá la intensidad, enfocate en la técnica...)"
            value={sessionNote}
            onChange={e => { setSessionNote(e.target.value); setNoteSaved(false); }}
          />
          <div className="flex justify-end mt-1.5">
            <button
              disabled={noteSaved || saveSessionNote.isPending}
              onClick={() => saveSessionNote.mutate()}
              className="text-[10px] font-medium px-3 py-1.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-40 disabled:cursor-default transition-opacity"
            >
              {noteSaved ? "Guardado" : saveSessionNote.isPending ? "Guardando..." : "Guardar mensaje"}
            </button>
          </div>
        </div>
      )}

      {/* Estimado del entrenamiento aeróbico del día (incluye micro y macro pausas) */}
      {aeroEstimate.any && (
        <div className="mb-3 flex items-center gap-3 bg-sky-500/10 border border-sky-500/30 rounded-lg px-3 py-2">
          <span className="text-sky-500">⏱</span>
          <div className="text-xs">
            <span className="text-muted-foreground">Estimado aeróbico del día: </span>
            <span className="font-bold text-foreground">{aeroMin} min</span>
            {aeroEstimate.meters > 0 && (
              <><span className="text-muted-foreground"> · </span><span className="font-bold text-foreground">{aeroKm % 1 === 0 ? aeroKm : aeroKm.toFixed(2)} km</span></>
            )}
            <span className="text-[10px] text-muted-foreground"> (con micro y macro pausas)</span>
          </div>
        </div>
      )}

      {!blocks.length ? (
        <p className="text-xs text-muted-foreground">Sin ejercicios.</p>
      ) : (
        blocks.map(blockNum => {
          const blockExercises = dayExercises.filter((re: any) => re.block_number === blockNum);
          const isSaving = savingBlockNum === blockNum;
          return (
            <div key={blockNum} className="mb-3 group">
              <div className="flex items-center gap-1 mb-1">
                <p className="text-[10px] font-bold text-primary uppercase tracking-wider flex-1">Bloque {blockNum}</p>
                {/* Guardar como bloque en biblioteca */}
                {isSaving ? (
                  <form
                    className="flex items-center gap-1"
                    onSubmit={e => {
                      e.preventDefault();
                      if (saveBlockName.trim()) saveBlockToLibrary.mutate({ blockNum, name: saveBlockName });
                    }}
                  >
                    <input
                      autoFocus
                      value={saveBlockName}
                      onChange={e => setSaveBlockName(e.target.value)}
                      onKeyDown={e => { if (e.key === "Escape") { setSavingBlockNum(null); setSaveBlockName(""); } }}
                      placeholder="Nombre del bloque..."
                      className="h-6 px-2 text-[10px] rounded border border-primary bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-36"
                    />
                    <button
                      type="submit"
                      disabled={!saveBlockName.trim() || saveBlockToLibrary.isPending}
                      className="h-6 px-2 text-[10px] rounded bg-primary text-primary-foreground disabled:opacity-40 font-medium"
                    >
                      Guardar
                    </button>
                    <button
                      type="button"
                      onClick={() => { setSavingBlockNum(null); setSaveBlockName(""); }}
                      className="h-6 px-1 text-[10px] rounded hover:bg-secondary text-muted-foreground"
                    >
                      ✕
                    </button>
                  </form>
                ) : (
                  <button
                    onClick={() => { setSavingBlockNum(blockNum); setSaveBlockName(`Bloque ${blockNum}`); }}
                    className="p-0.5 rounded hover:bg-secondary/60 transition-colors opacity-0 group-hover:opacity-100"
                    title="Guardar bloque en biblioteca"
                  >
                    <LibraryBig className="h-3 w-3 text-muted-foreground" />
                  </button>
                )}
                {/* Copiar este bloque directo a otro alumno */}
                <button
                  onClick={() => {
                    setCopyBlockNum(blockNum);
                    setCopyBlockDate(format(new Date(), "yyyy-MM-dd"));
                    setCopyBlockClient(""); setCopyBlockClientName(""); setCopyBlockClientSearch("");
                  }}
                  className="p-0.5 rounded hover:bg-secondary/60 transition-colors opacity-0 group-hover:opacity-100"
                  title="Copiar bloque a un alumno"
                >
                  <Copy className="h-3 w-3 text-muted-foreground" />
                </button>
                {editable && (
                  <>
                    <button
                      disabled={blockNum === blocks[0]}
                      onClick={() => {
                        const idx = blocks.indexOf(blockNum);
                        moveBlock.mutate({ blockA: blockNum, blockB: blocks[idx - 1] });
                      }}
                      className="p-0.5 rounded hover:bg-secondary/60 disabled:opacity-25 disabled:cursor-default transition-colors"
                      title="Subir bloque"
                    >
                      <ChevronUp className="h-3 w-3 text-muted-foreground" />
                    </button>
                    <button
                      disabled={blockNum === blocks[blocks.length - 1]}
                      onClick={() => {
                        const idx = blocks.indexOf(blockNum);
                        moveBlock.mutate({ blockA: blockNum, blockB: blocks[idx + 1] });
                      }}
                      className="p-0.5 rounded hover:bg-secondary/60 disabled:opacity-25 disabled:cursor-default transition-colors"
                      title="Bajar bloque"
                    >
                      <ChevronDown className="h-3 w-3 text-muted-foreground" />
                    </button>
                  </>
                )}
              </div>
              <div className="space-y-1">
                {blockExercises.map((re: any, exIdx: number) => {
                  const isEditing = editingId === re.id;
                  const showHistory = historyExerciseId === re.exercise_id;
                  return (
                    <div key={re.id} className="bg-secondary/50 rounded-lg px-3 py-1.5">
                      <div className="flex items-center justify-between">
                        {isEditing ? (
                          <div className="flex flex-col gap-1.5 flex-1">
                            <p className="text-xs font-medium text-foreground">{re.exercises?.name}</p>
                            {re.workout_type === "aerobic" ? (
                              /* Aeróbico: Series × Reps · Tiempo (seg) · Metros (m) · Micro/Macro pausa */
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Input type="number" className="w-12 h-7 text-xs" value={editSets} onChange={e => setEditSets(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">ser</span>
                                <span className="text-xs text-muted-foreground">×</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editReps} onChange={e => setEditReps(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">reps</span>
                                <span className="text-[10px] text-muted-foreground ml-1">tiempo</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editTiempoMin} onChange={e => setEditTiempoMin(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">min</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editDuration} onChange={e => setEditDuration(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">seg</span>
                                <span className="text-[10px] text-muted-foreground ml-1">dist.</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editKm} onChange={e => setEditKm(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">km</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editMetros} onChange={e => setEditMetros(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">m</span>
                                <span className="text-[10px] text-muted-foreground ml-1">micro</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editMicro} onChange={e => setEditMicro(e.target.value)} placeholder="0" />
                                <span className="text-[10px] text-muted-foreground">macro</span>
                                <Input type="number" className="w-12 h-7 text-xs" value={editMacro} onChange={e => setEditMacro(e.target.value)} placeholder="0" />
                              </div>
                            ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Input type="number" className="w-14 h-7 text-xs" value={editSets} onChange={e => setEditSets(e.target.value)} placeholder="S" />
                              <span className="text-xs text-muted-foreground">×</span>
                              <Input type="number" className="w-14 h-7 text-xs" value={editReps} onChange={e => setEditReps(e.target.value)} placeholder="R" />
                              <span className="text-xs text-muted-foreground">@</span>
                              <Input type="number" className="w-16 h-7 text-xs" value={editWeight} onChange={e => setEditWeight(e.target.value)} placeholder="0" />
                              {/* Primer input siempre es kg */}
                              <span className="text-xs text-muted-foreground">kg</span>
                              <div className="flex rounded-md border border-input overflow-hidden h-7">
                                {["kg", "seg", "m", "cm", "rir"].map(u => (
                                  <button key={u} type="button" onClick={() => setEditUnit(u)}
                                    className={`px-2 text-xs font-medium transition-colors ${editUnit === u ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-secondary"}`}>
                                    {u}
                                  </button>
                                ))}
                              </div>
                              {/* %RM: autocarga el peso como % del RM del alumno */}
                              {clientMaxWeights?.has(re.exercise_id) && (() => {
                                const rm = clientMaxWeights.get(re.exercise_id)!;
                                return (
                                  <div className="flex items-center gap-1 bg-primary/5 border border-primary/20 rounded px-1.5 h-7">
                                    <span className="text-[10px] text-muted-foreground whitespace-nowrap">RM {rm}kg ·</span>
                                    <Input
                                      type="number" className="w-10 h-6 text-xs px-1" value={editPct} placeholder="%"
                                      onChange={e => {
                                        setEditPct(e.target.value);
                                        const p = parseFloat(e.target.value);
                                        if (!isNaN(p)) setEditWeight(String(Math.round(rm * p / 100 * 2) / 2));
                                      }}
                                    />
                                    <span className="text-[10px] text-muted-foreground">%</span>
                                  </div>
                                );
                              })()}
                              {/* Segundo input solo para seg/m/cm — el primero (kg) no cambia */}
                              {editUnit !== "kg" && (
                                <>
                                  <span className="text-xs text-muted-foreground">×</span>
                                  <Input type="number" className="w-16 h-7 text-xs" value={editDistance} onChange={e => setEditDistance(e.target.value)} placeholder={editUnit} />
                                  <span className="text-xs text-muted-foreground">{editUnit}</span>
                                </>
                              )}
                            </div>
                            )}
                            {/* Selector de bloque — mover el ejercicio de bloque sin borrarlo */}
                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                              <span className="text-[10px] text-muted-foreground">Bloque:</span>
                              {blocks.map(b => (
                                <button key={b} type="button" onClick={() => setEditBlock(b)}
                                  className={`h-6 min-w-6 px-2 text-[10px] rounded font-medium transition-colors ${editBlock === b ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>
                                  {b}
                                </button>
                              ))}
                              <button type="button" onClick={() => setEditBlock((blocks.length ? Math.max(...blocks) : 0) + 1)}
                                className={`h-6 px-2 text-[10px] rounded font-medium transition-colors flex items-center gap-0.5 ${!blocks.includes(editBlock) ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>
                                <Plus className="h-2.5 w-2.5" /> nuevo
                              </button>
                            </div>
                            <div className="flex items-center gap-1 mt-1">
                              <Input
                                className="h-7 text-xs flex-1"
                                placeholder="Comentario (opcional)"
                                value={editNotes}
                                onChange={e => setEditNotes(e.target.value)}
                              />
                              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => updateExercise.mutate({
                                id: re.id,
                                sets: parseInt(editSets) || 1,
                                reps: parseInt(editReps) || 1,
                                weight: editWeight ? parseFloat(editWeight) : null,
                                unit: editUnit,
                                distance: editUnit !== "kg" && editDistance ? parseFloat(editDistance) : null,
                                notes: editNotes || null,
                                block: editBlock,
                                ...(re.workout_type === "aerobic" ? { aerobic: {
                                  // La duración es UN valor en la unidad elegida (seg o m)
                                  duration_seconds: (editTiempoMin || editDuration) ? ((parseInt(editTiempoMin) || 0) * 60 + (parseInt(editDuration) || 0)) : null,
                                  distance_meters: (editKm || editMetros) ? ((parseInt(editKm) || 0) * 1000 + (parseInt(editMetros) || 0)) : null,
                                  micro_pause: editMicro ? parseFloat(editMicro) : null,
                                  macro_pause: editMacro ? parseFloat(editMacro) : null,
                                } } : {}),
                              })}>
                                <Save className="h-3 w-3 text-primary" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => setEditingId(null)}>
                                <span className="text-xs text-muted-foreground">✕</span>
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <button
                              className="text-left flex-1"
                              onClick={() => {
                                if (!editable) return;
                                // Si tiene series fraccionadas activas, abrir ese editor directamente
                                if (re.set_groups?.length) {
                                  if (editingGroupsId === re.id) {
                                    setEditingGroupsId(null);
                                  } else {
                                    setEditingGroups(
                                      re.set_groups.map((g: any) => ({
                                        sets: String(g.sets),
                                        reps: String(g.reps),
                                        weight: g.weight != null ? String(g.weight) : "",
                                      }))
                                    );
                                    setEditNotes(re.notes ?? "");
                                    setEditingGroupsId(re.id);
                                  }
                                  return;
                                }
                                // Sin series fraccionadas → editor normal
                                setEditingId(re.id);
                                setEditSets(String(re.sets));
                                setEditReps(String(re.reps));
                                setEditWeight(re.weight != null ? String(re.weight) : "");
                                setEditPct("");

                                setEditUnit(re.unit ?? "kg");
                                setEditDistance(re.distance != null ? String(re.distance) : "");
                                setEditNotes(re.notes ?? "");
                                setEditBlock(re.block_number ?? 1);
                                setEditMicro(re.micro_pause != null ? String(re.micro_pause) : "");
                                setEditMacro(re.macro_pause != null ? String(re.macro_pause) : "");
                                // Aeróbico: la duración es un solo valor + unidad (seg o m)
                                if (re.workout_type === "aerobic") {
                                  setEditTiempoMin(re.duration_seconds != null ? String(Math.floor(re.duration_seconds / 60)) : "");
                                  setEditDuration(re.duration_seconds != null ? String(re.duration_seconds % 60) : "");
                                  setEditKm(re.distance_meters != null ? String(Math.floor(re.distance_meters / 1000)) : "");
                                  setEditMetros(re.distance_meters != null ? String(re.distance_meters % 1000) : "");

                                }
                              }}
                            >
                              <p className="text-xs font-medium text-foreground">{re.exercises?.name}</p>
                              {re.workout_type === "aerobic" ? (
                                <p className="text-[10px] text-muted-foreground">
                                  {re.sets ? `${re.sets}×${re.reps ?? "?"}` : ""}{re.duration_seconds ? ` · ${fmtSeg(re.duration_seconds)}` : ""}{re.distance_meters ? ` · ${fmtMetros(re.distance_meters)}` : ""}{re.micro_pause ? ` · micro ${re.micro_pause}s` : ""}{re.macro_pause ? ` · macro ${re.macro_pause}s` : ""}
                                  {!re.sets && !re.duration_seconds && !re.distance_meters ? "Aeróbico — tocá para editar" : ""}
                                </p>
                              ) : re.set_groups?.length ? (
                                re.set_groups.map((g: any, i: number) => (
                                  <p key={i} className="text-[10px] text-muted-foreground">
                                    {g.sets}×{g.reps}{g.weight ? ` @ ${g.weight}kg` : ""}{re.distance ? ` × ${re.distance}${re.unit ?? ""}` : ""}
                                  </p>
                                ))
                              ) : (
                                <p className="text-[10px] text-muted-foreground">
                                  {re.sets}×{re.reps}{re.weight ? ` @ ${re.weight}kg` : ""}{re.distance ? ` × ${re.distance}${re.unit ?? ""}` : ""}
                                </p>
                              )}
                              {re.notes && (
                                <p className="text-[10px] text-amber-500 mt-0.5 italic">💬 {re.notes}</p>
                              )}
                              {maxWeights[re.exercise_id] !== undefined && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-400 mt-0.5">
                                  <Trophy className="h-2.5 w-2.5" />
                                  {maxWeights[re.exercise_id] === "loading"
                                    ? "..."
                                    : maxWeights[re.exercise_id] !== null
                                      ? `Máx: ${maxWeights[re.exercise_id]} ${re.unit ?? "kg"}`
                                      : "Sin registros"}
                                </span>
                              )}
                            </button>
                            <div className="flex items-center gap-0.5">
                              {clientId && (() => {
                                const mw = maxWeights[re.exercise_id];
                                return (
                                  <Button
                                    variant="ghost" size="icon" className="h-6 w-6 relative"
                                    title="Peso máximo histórico"
                                    onClick={() => fetchMaxWeight(re.exercise_id)}
                                  >
                                    <Trophy className={`h-3 w-3 ${mw !== undefined ? "text-amber-400" : "text-muted-foreground"}`} />
                                  </Button>
                                );
                              })()}
                              {clientId && (
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6"
                                  title="Últimas sesiones"
                                  onClick={() => setHistoryExerciseId(showHistory ? null : re.exercise_id)}
                                >
                                  <History className={`h-3 w-3 ${showHistory ? "text-primary" : "text-muted-foreground"}`} />
                                </Button>
                              )}
                              {editable && (
                                <>
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6"
                                  disabled={exIdx === 0}
                                  title="Subir ejercicio"
                                  onClick={() => {
                                    const prev = blockExercises[exIdx - 1];
                                    moveExercise.mutate({ idA: re.id, idB: prev.id, orderA: re.order_index, orderB: prev.order_index });
                                  }}
                                >
                                  <ChevronUp className="h-3 w-3 text-muted-foreground" />
                                </Button>
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6"
                                  disabled={exIdx === blockExercises.length - 1}
                                  title="Bajar ejercicio"
                                  onClick={() => {
                                    const next = blockExercises[exIdx + 1];
                                    moveExercise.mutate({ idA: re.id, idB: next.id, orderA: re.order_index, orderB: next.order_index });
                                  }}
                                >
                                  <ChevronDown className="h-3 w-3 text-muted-foreground" />
                                </Button>
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6"
                                  title="Series progresivas"
                                  onClick={() => {
                                    if (editingGroupsId === re.id) {
                                      setEditingGroupsId(null);
                                    } else {
                                      const groups = re.set_groups?.length
                                        ? re.set_groups.map((g: any) => ({ sets: String(g.sets), reps: String(g.reps), weight: g.weight != null ? String(g.weight) : "" }))
                                        : [{ sets: String(re.sets ?? 3), reps: String(re.reps ?? 10), weight: re.weight != null ? String(re.weight) : "" }];
                                      setEditingGroups(groups);
                                      setEditNotes(re.notes ?? "");
                                      setEditingGroupsId(re.id);
                                    }
                                  }}
                                >
                                  <Layers className={`h-3 w-3 ${re.set_groups?.length ? "text-primary" : "text-muted-foreground"}`} />
                                </Button>
                                <Button
                                  variant="ghost" size="icon" className="h-6 w-6"
                                  title="Cambiar ejercicio"
                                  onClick={() => {
                                    setReplaceTarget(re);
                                    setSelectedExercises(new Set());
                                    setFilterCategory(""); setFilterSearch("");
                                    setAddExBlock(re.block_number ?? 1);
                                    setAddExOpen(true);
                                  }}
                                >
                                  <ArrowLeftRight className="h-3 w-3 text-muted-foreground" />
                                </Button>
                                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => deleteExercise.mutate(re.id)}>
                                  <Trash2 className="h-3 w-3 text-destructive" />
                                </Button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>

                      {/* Editor de series progresivas */}
                      {editingGroupsId === re.id && !isEditing && (
                        <div className="mt-2 pt-2 border-t border-border/50 space-y-1.5">
                          <p className="text-[10px] font-bold text-primary uppercase tracking-wider">Series progresivas</p>
                          {editingGroups.map((g, i) => (
                            <div key={i} className="flex items-center gap-1.5">
                              <span className="text-[10px] text-muted-foreground w-4">{i + 1}.</span>
                              <Input type="number" className="w-12 h-6 text-xs px-1" value={g.sets} onChange={e => setEditingGroups(prev => prev.map((x, j) => j === i ? { ...x, sets: e.target.value } : x))} placeholder="S" />
                              <span className="text-[10px] text-muted-foreground">×</span>
                              <Input type="number" className="w-12 h-6 text-xs px-1" value={g.reps} onChange={e => setEditingGroups(prev => prev.map((x, j) => j === i ? { ...x, reps: e.target.value } : x))} placeholder="R" />
                              <span className="text-[10px] text-muted-foreground">@</span>
                              <Input type="number" className="w-16 h-6 text-xs px-1" value={g.weight} onChange={e => setEditingGroups(prev => prev.map((x, j) => j === i ? { ...x, weight: e.target.value } : x))} placeholder="kg" />
                              <button onClick={() => setEditingGroups(prev => prev.filter((_, j) => j !== i))} className="text-destructive hover:opacity-70">
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                          {/* Comentario — disponible también con series progresivas */}
                          <Input
                            className="h-7 text-xs"
                            placeholder="Comentario (opcional)"
                            value={editNotes}
                            onChange={e => setEditNotes(e.target.value)}
                          />
                          <div className="flex gap-2 pt-1">
                            <button
                              className="text-[10px] text-primary hover:opacity-70 flex items-center gap-0.5"
                              onClick={() => setEditingGroups(prev => [...prev, { sets: "2", reps: "8", weight: "" }])}
                            >
                              <Plus className="h-3 w-3" /> Agregar grupo
                            </button>
                            <div className="flex-1" />
                            <button className="text-[10px] text-muted-foreground hover:opacity-70" onClick={() => setEditingGroupsId(null)}>Cancelar</button>
                            <button
                              className="text-[10px] text-primary font-bold hover:opacity-70"
                              onClick={() => updateSetGroups.mutate({ id: re.id, groups: editingGroups, notes: editNotes.trim() || null })}
                            >
                              Guardar
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Panel historial por ejercicio */}
                      {showHistory && !isEditing && (
                        <div className="mt-2 pt-2 border-t border-border/50">
                          <p className="text-[10px] font-bold text-primary uppercase tracking-wider mb-1.5">Últimas 3 sesiones</p>
                          {historyFetching ? (
                            <p className="text-[10px] text-muted-foreground">Cargando...</p>
                          ) : !exerciseHistory?.length ? (
                            <p className="text-[10px] text-muted-foreground">Sin registros anteriores.</p>
                          ) : (
                            <div className="space-y-1.5">
                              {exerciseHistory.map((session, i) => (
                                <div key={i}>
                                  <p className="text-[10px] font-medium text-muted-foreground mb-0.5">
                                    {format(new Date(session.date + "T12:00:00"), "d MMM yyyy", { locale: es })}
                                  </p>
                                  <div className="flex flex-wrap gap-1">
                                    {session.logs.map((l: any, j: number) => (
                                      <span key={j} className="text-[10px] px-1.5 py-0.5 rounded bg-card border border-border text-foreground">
                                        {re.workout_type === "aerobic"
                                          ? `S${l.set_number}: ${l.duration_done ? `${l.duration_done}s` : ""}${l.duration_done && l.distance_done ? " · " : ""}${l.distance_done ? `${l.distance_done}m` : ""}${!l.duration_done && !l.distance_done ? "hecho" : ""}`
                                          : <>S{l.set_number}: {l.reps_done ?? "—"} rep{l.weight_used ? ` @ ${l.weight_used}kg` : ""}{l.distance_done ? ` × ${l.distance_done}${re.unit ?? ""}` : ""}</>}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })
      )}

      {editable && (
        <>
          <div className="flex gap-2 mt-1 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => {
            const maxBlock = dayExercises.length ? Math.max(...dayExercises.map((re: any) => re.block_number)) : 1;
            setAddExBlock(maxBlock);
            setAddExOpen(true);
          }}>
            <Plus className="h-3 w-3 mr-1" />Agregar Ejercicio
          </Button>
          <Button variant="outline" size="sm" onClick={() => setInsertBlockOpen(true)}>
            <LibraryBig className="h-3 w-3 mr-1" />Insertar Bloque
          </Button>
        </div>

          <Dialog open={addExOpen} onOpenChange={(open) => {
            setAddExOpen(open);
            if (!open) {
              setFilterCategory("");
              setFilterSearch("");
              setSelectedExercises(new Set());
              setReplaceTarget(null);
            }
          }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
              <DialogHeader><DialogTitle>{replaceTarget ? "Cambiar ejercicio" : `Agregar Ejercicios - Día ${selectedDay}`}</DialogTitle></DialogHeader>
              <div className="space-y-4 mt-4">

                {/* Sugeridos (solo al cambiar): últimos de la misma categoría, 3 meses */}
                {replaceTarget && changeSuggestions.length > 0 && (
                  <div>
                    <label className="text-xs text-muted-foreground">Últimos 5 usados en esta categoría (3 meses)</label>
                    <div className="mt-1 border border-primary/30 bg-primary/5 rounded-lg overflow-hidden max-h-44 overflow-y-auto">
                      {changeSuggestions.map(s => (
                        <button
                          key={s.ex.id}
                          type="button"
                          onClick={() => replaceExercise.mutate({ re: replaceTarget, newExId: s.ex.id })}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-secondary transition-colors flex items-center justify-between gap-2"
                        >
                          <span className="text-foreground truncate">{s.ex.name}</span>
                          <span className="text-[11px] text-muted-foreground shrink-0">{fmtAgo(s.lastDate)}</span>
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">O elegí cualquier otro de la lista completa, abajo.</p>
                  </div>
                )}

                {/* 1. Bloque (solo al agregar) */}
                {!replaceTarget && (
                <div>
                  <label className="text-xs text-muted-foreground">Bloque</label>
                  <Input type="number" min="1" className="mt-1" value={addExBlock} onChange={e => setAddExBlock(e.target.value === "" ? 1 : parseInt(e.target.value) || 1)} onFocus={e => e.target.select()} />
                </div>
                )}

                {/* 2. Categoría */}
                <div>
                  <label className="text-xs text-muted-foreground">Categoría</label>
                  <select
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground mt-1"
                    value={filterCategory}
                    onChange={e => {
                      setFilterCategory(e.target.value);
                      setFilterSearch("");
                    }}
                  >
                    <option value="">Todas las categorías</option>
                    {dayCategories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                {/* 3. Lista de ejercicios con selección múltiple */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs text-muted-foreground">{replaceTarget ? "Todos los ejercicios" : "Ejercicios"}</label>
                    <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setCreateExOpen(true)}>
                      <PlusCircle className="h-3 w-3 mr-1" />Nuevo
                    </Button>
                  </div>
                  <div className="border border-input rounded-lg overflow-hidden">
                    <div className="border-b border-input px-3 py-2">
                      <Input
                        className="h-7 text-xs border-0 p-0 focus-visible:ring-0 bg-transparent"
                        placeholder="Buscar..."
                        value={filterSearch}
                        onChange={e => setFilterSearch(e.target.value)}
                      />
                    </div>
                    <div className="max-h-32 overflow-y-auto">
                      {filteredExercises.length === 0 ? (
                        <p className="text-xs text-muted-foreground px-3 py-3 text-center">Sin resultados.</p>
                      ) : (
                        filteredExercises.map(ex => {
                          const isSelected = selectedExercises.has(ex.id);
                          return (
                            <button
                              key={ex.id}
                              type="button"
                              onClick={() => {
                                if (replaceTarget) {
                                  replaceExercise.mutate({ re: replaceTarget, newExId: ex.id });
                                  return;
                                }
                                setSelectedExercises(prev => {
                                  const next = new Set(prev);
                                  next.has(ex.id) ? next.delete(ex.id) : next.add(ex.id);
                                  return next;
                                });
                              }}
                              className={`w-full text-left px-3 py-2 text-sm transition-colors flex items-center justify-between ${
                                isSelected
                                  ? "bg-primary text-primary-foreground"
                                  : "hover:bg-secondary text-foreground"
                              }`}
                            >
                              <span>{ex.name}</span>
                              {isSelected && <span className="text-xs">✓</span>}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* 4. Seleccionados (memoria entre categorías) */}
                {selectedExercises.size > 0 && (
                  <div className="bg-secondary/30 rounded-lg px-3 py-2">
                    <p className="text-xs text-muted-foreground mb-2">Seleccionados ({selectedExercises.size}):</p>
                    <div className="flex flex-wrap gap-1">
                      {Array.from(selectedExercises).map(id => {
                        const ex = exercises?.find(e => e.id === id);
                        return ex ? (
                          <span key={id} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-primary/10 text-primary">
                            {ex.name}
                            <button onClick={() => setSelectedExercises(prev => {
                              const next = new Set(prev);
                              next.delete(id);
                              return next;
                            })}>✕</button>
                          </span>
                        ) : null;
                      })}
                    </div>
                  </div>
                )}

                {replaceTarget ? (
                  <p className="text-xs text-muted-foreground text-center">
                    Elegí un ejercicio de la lista para reemplazar el actual. Se conservan series, reps y peso.
                  </p>
                ) : (
                  <Button
                    className="w-full"
                    onClick={() => addExercise.mutate()}
                    disabled={selectedExercises.size === 0}
                  >
                    Agregar {selectedExercises.size > 0 ? `${selectedExercises.size} ejercicio${selectedExercises.size > 1 ? "s" : ""}` : ""}
                  </Button>
                )}
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={createExOpen} onOpenChange={setCreateExOpen}>
            <DialogContent>
              <DialogHeader><DialogTitle>Crear Ejercicio Nuevo</DialogTitle></DialogHeader>
              <div className="space-y-4 mt-4">
                <Input
                  placeholder="Nombre del ejercicio *"
                  value={newExName}
                  onChange={e => setNewExName(e.target.value)}
                />
                <div>
                  <label className="text-xs text-muted-foreground">Categoría (opcional)</label>
                  <select
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground mt-1"
                    value={newExCategoryId}
                    onChange={e => setNewExCategoryId(e.target.value)}
                  >
                    <option value="">Sin categoría</option>
                    {dayCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <Button
                  className="w-full"
                  onClick={() => createExercise.mutate()}
                  disabled={!newExName.trim()}
                >
                  Crear y seleccionar
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}

      {/* Dialog: copiar bloque directo a otro alumno */}
      <Dialog open={copyBlockNum !== null} onOpenChange={(o) => { if (!o) { setCopyBlockNum(null); setCopyBlockClient(""); setCopyBlockClientName(""); setCopyBlockClientSearch(""); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Copiar Bloque {copyBlockNum} a un alumno</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            {/* Alumno destino */}
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Alumno</label>
              {copyBlockClient ? (
                <div className="flex items-center justify-between h-10 px-3 rounded-lg bg-primary/10 border border-primary/30">
                  <span className="text-sm font-medium text-primary">{copyBlockClientName}</span>
                  <button onClick={() => { setCopyBlockClient(""); setCopyBlockClientName(""); setCopyBlockClientSearch(""); }}>
                    <Trash2 className="h-3.5 w-3.5 text-primary/60 hover:text-primary" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input placeholder="Buscar alumno..." className="pl-10" value={copyBlockClientSearch} onChange={e => setCopyBlockClientSearch(e.target.value)} autoFocus />
                </div>
              )}
              {!copyBlockClient && copyBlockClientSearch && (
                <div className="mt-1 border border-border rounded-lg bg-card max-h-40 overflow-y-auto">
                  {(copyClients ?? []).filter((c: any) => c.name.toLowerCase().includes(copyBlockClientSearch.toLowerCase())).map((c: any) => (
                    <button key={c.id}
                      onClick={() => { setCopyBlockClient(c.id); setCopyBlockClientName(c.name); setCopyBlockClientSearch(""); }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-secondary transition-colors">
                      {c.name}
                    </button>
                  ))}
                  {!(copyClients ?? []).filter((c: any) => c.name.toLowerCase().includes(copyBlockClientSearch.toLowerCase())).length && (
                    <p className="text-xs text-muted-foreground px-3 py-2">Sin resultados.</p>
                  )}
                </div>
              )}
            </div>
            {/* Día destino (días de la semana — próxima ocurrencia) */}
            <div>
              <label className="text-xs text-muted-foreground block mb-1">¿Qué día?</label>
              <div className="flex gap-1">
                {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d, i) => {
                  const today0 = new Date(); today0.setHours(0, 0, 0, 0);
                  let date = addDays(startOfWeek(today0, { weekStartsOn: 1 }), i);
                  if (date < today0) date = addDays(date, 7); // si ya pasó esta semana → la próxima
                  const dateStr = format(date, "yyyy-MM-dd");
                  const selected = copyBlockDate === dateStr;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setCopyBlockDate(dateStr)}
                      className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
                        selected ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
              {copyBlockDate && (
                <p className="text-[10px] text-muted-foreground mt-1 capitalize">
                  {format(new Date(copyBlockDate + "T12:00:00"), "EEEE d 'de' MMMM", { locale: es })} — se agrega al final de ese día.
                </p>
              )}
            </div>
            <Button
              className="w-full"
              disabled={!copyBlockClient || !copyBlockDate || copyBlockToClient.isPending}
              onClick={() => copyBlockToClient.mutate({ blockNum: copyBlockNum!, clientId: copyBlockClient, dateStr: copyBlockDate })}
            >
              <Copy className="h-4 w-4 mr-2" />
              {copyBlockToClient.isPending ? "Copiando..." : "Copiar bloque"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: insertar bloque desde biblioteca */}
      <Dialog open={insertBlockOpen} onOpenChange={setInsertBlockOpen}>
        <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Insertar bloque desde biblioteca</DialogTitle>
          </DialogHeader>
          <div className="mt-2 space-y-2">
            {!savedBlocks?.length ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                No hay bloques guardados. Creá uno en la sección <span className="font-medium">Bloques</span>.
              </p>
            ) : (
              savedBlocks.map((block: any) => {
                const exs = [...(block.workout_block_exercises ?? [])].sort((a: any, b: any) => a.order_index - b.order_index);
                return (
                  <button
                    key={block.id}
                    disabled={insertBlock.isPending}
                    onClick={() => insertBlock.mutate(block)}
                    className="w-full text-left bg-card border border-border rounded-xl p-4 hover:border-primary/50 hover:bg-primary/5 transition-all group"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Layers className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-semibold text-foreground group-hover:text-primary transition-colors">{block.name}</span>
                      <span className="text-[10px] text-muted-foreground ml-auto">{exs.length} ej.</span>
                    </div>
                    {exs.length > 0 && (
                      <div className="space-y-0.5 ml-6">
                        {exs.map((be: any, i: number) => (
                          <p key={i} className="text-xs text-muted-foreground">
                            {be.exercises?.name}
                            {be.sets && be.reps ? ` — ${be.sets}×${be.reps}${be.weight ? ` @ ${be.weight}${be.unit ?? "kg"}` : ""}` : ""}
                          </p>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
