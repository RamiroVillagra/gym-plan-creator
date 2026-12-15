-- Peso maximo (RM) por alumno y ejercicio, guardado como test. Se usa en la
-- planificacion para autocargar el peso a partir de un porcentaje.
CREATE TABLE IF NOT EXISTS public.max_weight_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  exercise_id uuid NOT NULL REFERENCES public.exercises(id) ON DELETE CASCADE,
  test_date date NOT NULL DEFAULT CURRENT_DATE,
  value numeric NOT NULL,   -- kg
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.max_weight_tests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read max_weight_tests"   ON public.max_weight_tests FOR SELECT USING (true);
CREATE POLICY "Anyone can insert max_weight_tests" ON public.max_weight_tests FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update max_weight_tests" ON public.max_weight_tests FOR UPDATE USING (true);
CREATE POLICY "Anyone can delete max_weight_tests" ON public.max_weight_tests FOR DELETE USING (true);
