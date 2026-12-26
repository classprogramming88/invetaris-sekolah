-- Add the Apps Script return-request/PJ approval workflow to Supabase.
-- Existing loan rows are preserved; this migration is additive.

DO $$ BEGIN
  CREATE TYPE public.asset_loan_return_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.asset_loans
  ADD COLUMN IF NOT EXISTS issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'asset_loans_id_unit_unique'
      AND conrelid = 'public.asset_loans'::regclass
  ) THEN
    ALTER TABLE public.asset_loans
      ADD CONSTRAINT asset_loans_id_unit_unique UNIQUE (id, unit_id);
  END IF;
END $$;

-- A physical asset can have at most one unreturned loan at a time.
CREATE UNIQUE INDEX IF NOT EXISTS asset_loans_one_open_per_asset_idx
  ON public.asset_loans (asset_id)
  WHERE returned_at IS NULL;

CREATE TABLE IF NOT EXISTS public.asset_loan_return_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES public.units(id) ON DELETE RESTRICT,
  loan_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  requested_at timestamptz NOT NULL DEFAULT now(),
  requested_condition text NOT NULL
    CHECK (requested_condition IN ('Baik', 'Rusak Ringan', 'Rusak Berat')),
  status public.asset_loan_return_status NOT NULL DEFAULT 'pending',
  processed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  processed_at timestamptz,
  rejection_reason text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, unit_id),
  FOREIGN KEY (loan_id, unit_id)
    REFERENCES public.asset_loans(id, unit_id) ON DELETE RESTRICT,
  CHECK (
    (status = 'pending' AND processed_by IS NULL AND processed_at IS NULL AND rejection_reason IS NULL)
    OR (status = 'approved' AND processed_by IS NOT NULL AND processed_at IS NOT NULL AND rejection_reason IS NULL)
    OR (status = 'rejected' AND processed_by IS NOT NULL AND processed_at IS NOT NULL AND nullif(trim(rejection_reason), '') IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS asset_loan_one_pending_return_request_idx
  ON public.asset_loan_return_requests (loan_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS asset_loan_return_requests_unit_created_idx
  ON public.asset_loan_return_requests (unit_id, requested_at DESC);

ALTER TABLE public.asset_loan_return_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY asset_loan_return_requests_view
  ON public.asset_loan_return_requests FOR SELECT TO authenticated
  USING (public.can_view_unit(unit_id));
CREATE POLICY asset_loan_return_requests_submit
  ON public.asset_loan_return_requests FOR INSERT TO authenticated
  WITH CHECK (
    requested_by = auth.uid()
    AND status = 'pending'
    AND processed_by IS NULL
    AND processed_at IS NULL
    AND public.can_operate_unit(unit_id)
  );
CREATE POLICY asset_loan_return_requests_process
  ON public.asset_loan_return_requests FOR UPDATE TO authenticated
  USING (status = 'pending' AND public.can_operate_unit(unit_id))
  WITH CHECK (public.can_operate_unit(unit_id));

GRANT SELECT, INSERT, UPDATE ON public.asset_loan_return_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_asset_loan_return_request_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  linked_asset_id uuid;
BEGIN
  SELECT l.asset_id INTO linked_asset_id
    FROM public.asset_loans l
    JOIN public.assets a ON a.id = l.asset_id AND a.unit_id = l.unit_id
   WHERE l.id = NEW.loan_id
     AND l.unit_id = NEW.unit_id
     AND l.returned_at IS NULL
     AND a.status = 'loaned'
   FOR UPDATE OF l, a;
  IF linked_asset_id IS NULL THEN
    RAISE EXCEPTION 'Only an open loan with a currently loaned asset can receive a return request';
  END IF;
  NEW.status := 'pending';
  NEW.processed_by := NULL;
  NEW.processed_at := NULL;
  NEW.rejection_reason := NULL;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_asset_loan_return_request_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending return requests can be processed';
  END IF;
  IF NEW.status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'A pending request must be approved or rejected';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.unit_id IS DISTINCT FROM OLD.unit_id
     OR NEW.loan_id IS DISTINCT FROM OLD.loan_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
     OR NEW.requested_condition IS DISTINCT FROM OLD.requested_condition THEN
    RAISE EXCEPTION 'Return request identity and submitted details are immutable';
  END IF;
  IF NEW.status = 'rejected' AND nullif(trim(NEW.rejection_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A rejection reason is required';
  END IF;
  IF NEW.status = 'approved' THEN
    NEW.rejection_reason := NULL;
  END IF;
  NEW.processed_by := auth.uid();
  NEW.processed_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_asset_loan_return_decision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  loan_asset_id uuid;
BEGIN
  IF NEW.status = 'approved' THEN
    UPDATE public.asset_loans
       SET returned_at = NEW.processed_at,
           return_condition = NEW.requested_condition,
           processed_by = NEW.processed_by
     WHERE id = NEW.loan_id
       AND unit_id = NEW.unit_id
       AND returned_at IS NULL
     RETURNING asset_id INTO loan_asset_id;

    IF loan_asset_id IS NULL THEN
      RAISE EXCEPTION 'Loan is already returned or no longer open';
    END IF;

    UPDATE public.assets
       SET status = CASE
         WHEN NEW.requested_condition = 'Baik' THEN 'available'::public.asset_status
         ELSE 'in_repair'::public.asset_status
       END,
           condition = NEW.requested_condition,
           updated_at = now()
     WHERE id = loan_asset_id
       AND unit_id = NEW.unit_id
       AND status = 'loaned';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Linked asset was not found in the loan unit';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER asset_loan_return_request_validate_insert
  BEFORE INSERT ON public.asset_loan_return_requests
  FOR EACH ROW EXECUTE FUNCTION public.validate_asset_loan_return_request_insert();
CREATE TRIGGER asset_loan_return_request_validate
  BEFORE UPDATE ON public.asset_loan_return_requests
  FOR EACH ROW EXECUTE FUNCTION public.validate_asset_loan_return_request_transition();
CREATE TRIGGER asset_loan_return_request_apply_decision
  AFTER UPDATE OF status ON public.asset_loan_return_requests
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.apply_asset_loan_return_decision();
CREATE TRIGGER asset_loan_return_requests_touch_updated_at
  BEFORE UPDATE ON public.asset_loan_return_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Requests are append-only; no DELETE policy is created. Existing loan CRUD and RLS remain intact.
