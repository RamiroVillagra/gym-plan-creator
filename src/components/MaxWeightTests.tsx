import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Plus, Trash2, Dumbbell, Search } from "lucide-react";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";

// Pesos maximos (RM) por alumno y ejercicio. Se cargan desde Estadisticas ->
// Fuerza y se usan en la planificacion para autocargar el peso por porcentaje.
// Tambien se puede ESTIMAR el RM a partir de reps x peso, con la tabla de % 1RM.

type RM = { id: string; exercise_id: string; test_date: string; value: number; notes: string | null; exercises?: { name: string } | null };

// Tabla % del 1RM segun repeticiones (reps -> % del maximo)
const RM_TABLE: [number, number][] = [
  [1, 100], [2, 95], [3, 93], [4, 90], [5, 87], [6, 85], [7, 83], [8, 80],
  [9, 77], [10, 75], [11, 70], [12, 67], [15, 65],
];
const pctForReps = (r: number): number => {
  if (r <= 1) return 100;
  for (let i = 0; i < RM_TABLE.length; i++) {
    if (RM_TABLE[i][0] === r) return RM_TABLE[i][1];
    if (RM_TABLE[i][0] > r) {
      const [r0, p0] = RM_TABLE[i - 1]; const [r1, p1] = RM_TABLE[i];
      return p0 + (p1 - p0) * (r - r0) / (r1 - r0);
    }
  }
  return RM_TABLE[RM_TABLE.length - 1][1]; // reps > 15: se toma el ultimo %
};
const estimate1RM = (weight: number, reps: number): number => {
  const pct = pctForReps(reps);
  return pct > 0 ? Math.round(weight / (pct / 100) * 2) / 2 : weight;
};

export default function MaxWeightTests({ clientId, readOnly = false }: { clientId: string; readOnly?: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [exSearch, setExSearch] = useState("");
  const [exerciseId, setExerciseId] = useState("");
  const [exerciseName, setExerciseName] = useState("");
  const [inputMode, setInputMode] = useState<"directo" | "estimar">("directo");
  const [value, setValue] = useState("");           // RM directo (kg)
  const [estReps, setEstReps] = useState("");        // estimar: reps
  const [estWeight, setEstWeight] = useState("");    // estimar: peso (kg)
  const [testDate, setTestDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [notes, setNotes] = useState("");

  const estRM = (estReps && estWeight) ? estimate1RM(parseFloat(estWeight) || 0, parseInt(estReps) || 0) : null;

  const { data: exercises } = useQuery({
    queryKey: ["strength-exercises"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("exercises").select("id, name, type").order("name");
      if (error) throw error;
      return (data ?? []).filter((e: any) => (e.type ?? "strength") !== "aerobic") as { id: string; name: string }[];
    },
  });

  const { data: rms, isLoading } = useQuery({
    queryKey: ["max-weight-tests", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("max_weight_tests").select("*, exercises(name)").eq("client_id", clientId)
        .order("test_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as RM[];
    },
  });

  const resetForm = () => {
    setExerciseId(""); setExerciseName(""); setExSearch(""); setInputMode("directo");
    setValue(""); setEstReps(""); setEstWeight("");
    setTestDate(format(new Date(), "yyyy-MM-dd")); setNotes("");
  };

  const addRM = useMutation({
    mutationFn: async () => {
      if (!exerciseId) throw new Error("empty");
      let finalValue = 0; let finalNotes = notes.trim() || null;
      if (inputMode === "directo") {
        if (!value) throw new Error("empty");
        finalValue = parseFloat(value) || 0;
      } else {
        const r = parseInt(estReps) || 0; const w = parseFloat(estWeight) || 0;
        if (!r || !w) throw new Error("empty");
        finalValue = estimate1RM(w, r);
        if (!finalNotes) finalNotes = `Estimado de ${r} reps x ${w} kg`;
      }
      const { error } = await (supabase as any).from("max_weight_tests").insert({
        client_id: clientId, exercise_id: exerciseId, test_date: testDate, value: finalValue, notes: finalNotes,
      });
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["max-weight-tests", clientId] }); resetForm(); setOpen(false); toast.success("RM guardado"); },
    onError: (e: any) => { if (e?.message !== "empty") toast.error("No se pudo guardar el RM"); },
  });

  const deleteRM = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("max_weight_tests").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["max-weight-tests", clientId] }); toast.info("RM eliminado"); },
    onError: () => toast.error("No se pudo eliminar"),
  });

  const exResults = useMemo(
    () => (exercises ?? []).filter(e => e.name.toLowerCase().includes(exSearch.toLowerCase())).slice(0, 8),
    [exercises, exSearch]
  );
  const canSave = !!exerciseId && (inputMode === "directo" ? !!value : (!!estReps && !!estWeight));

  return (
    <div className="bg-card border border-border rounded-xl p-5 mb-8">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="font-heading font-semibold text-foreground flex items-center gap-2">
          <Dumbbell className="h-5 w-5 text-primary" /> Pesos maximos (RM)
        </h2>
        {!readOnly && (
          <button
            onClick={() => { setOpen(v => !v); if (!open) resetForm(); }}
            className="inline-flex items-center gap-1 rounded-lg bg-primary text-primary-foreground px-3 h-8 text-xs font-medium hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" /> {open ? "Cerrar" : "Cargar RM"}
          </button>
        )}
      </div>

      {open && (
        <form onSubmit={e => { e.preventDefault(); addRM.mutate(); }} className="space-y-3 bg-secondary/30 rounded-lg p-3 mb-4">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">Ejercicio</label>
            {exerciseId ? (
              <div className="flex items-center justify-between h-9 px-3 rounded-lg bg-primary/10 border border-primary/30">
                <span className="text-sm font-medium text-primary">{exerciseName}</span>
                <button type="button" onClick={() => { setExerciseId(""); setExerciseName(""); setExSearch(""); }} className="text-primary/60 hover:text-primary text-xs">cambiar</button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input value={exSearch} onChange={e => setExSearch(e.target.value)} placeholder="Buscar ejercicio..." className="h-9 pl-9" />
                </div>
                {exSearch && (
                  <div className="mt-1 border border-border rounded-lg bg-card overflow-hidden max-h-40 overflow-y-auto">
                    {exResults.length === 0 ? (
                      <p className="text-xs text-muted-foreground px-3 py-2">Sin resultados.</p>
                    ) : exResults.map(e => (
                      <button key={e.id} type="button" onClick={() => { setExerciseId(e.id); setExerciseName(e.name); setExSearch(""); }}
                        className="w-full text-left px-3 py-2 text-sm text-foreground hover:bg-secondary transition-colors">
                        {e.name}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Modo: RM directo o estimar por reps x peso */}
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">Como cargar el RM</label>
            <div className="flex gap-1">
              {(["directo", "estimar"] as const).map(mm => (
                <button key={mm} type="button" onClick={() => setInputMode(mm)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${inputMode === mm ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>
                  {mm === "directo" ? "RM directo" : "Estimar (reps x peso)"}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 flex-wrap items-end">
            {inputMode === "directo" ? (
              <div className="w-28">
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">Peso (kg)</label>
                <Input type="number" step="0.5" min={0} value={value} onChange={e => setValue(e.target.value)} placeholder="0" className="h-9" />
              </div>
            ) : (
              <>
                <div className="w-20">
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">Reps</label>
                  <Input type="number" min={1} value={estReps} onChange={e => setEstReps(e.target.value)} placeholder="0" className="h-9" />
                </div>
                <span className="text-xs text-muted-foreground pb-2.5">x</span>
                <div className="w-24">
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">Peso (kg)</label>
                  <Input type="number" step="0.5" min={0} value={estWeight} onChange={e => setEstWeight(e.target.value)} placeholder="0" className="h-9" />
                </div>
                <div className="pb-1.5">
                  <span className="text-[11px] text-muted-foreground">RM estimado: </span>
                  <span className="text-sm font-bold text-primary">{estRM != null ? `${estRM} kg` : "—"}</span>
                </div>
              </>
            )}
            <div className="w-36">
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">Fecha</label>
              <Input type="date" value={testDate} onChange={e => setTestDate(e.target.value)} className="h-9" />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1">Nota (opcional)</label>
            <Input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Observaciones..." className="h-9" />
          </div>

          <button type="submit" disabled={!canSave || addRM.isPending}
            className="w-full h-9 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">
            {inputMode === "estimar" && estRM != null ? `Guardar RM estimado (${estRM} kg)` : "Guardar RM"}
          </button>
        </form>
      )}

      {isLoading ? (
        <p className="text-sm text-muted-foreground py-6 text-center">Cargando...</p>
      ) : !rms?.length ? (
        <p className="text-sm text-muted-foreground py-6 text-center">{readOnly ? "Todavia no tenes RM cargados." : "Sin RM cargados. Carga el primero."}</p>
      ) : (
        <div className="divide-y divide-border/60">
          {rms.map(r => (
            <div key={r.id} className="flex items-center gap-3 py-2.5">
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-semibold text-foreground truncate">{r.exercises?.name ?? "Ejercicio"}</span>
                  <span className="text-[11px] text-muted-foreground shrink-0">{format(parseISO(r.test_date), "d MMM yyyy", { locale: es })}</span>
                </div>
                {r.notes && <p className="text-[11px] text-muted-foreground truncate">{r.notes}</p>}
              </div>
              <span className="text-sm font-bold text-primary shrink-0">{r.value} kg</span>
              {!readOnly && (
                <button onClick={() => deleteRM.mutate(r.id)} title="Eliminar" className="p-1 rounded-md hover:bg-secondary text-destructive transition-colors shrink-0">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {!readOnly && (
        <p className="text-[10px] text-muted-foreground mt-2">
          Al planificar un ejercicio de fuerza, podes usar un % de este RM para autocargar el peso.
        </p>
      )}
    </div>
  );
}
