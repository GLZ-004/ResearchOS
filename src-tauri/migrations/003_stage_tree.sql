ALTER TABLE stages ADD COLUMN parent_stage_id TEXT REFERENCES stages(id) ON DELETE SET NULL;
ALTER TABLE stages ADD COLUMN branch_name TEXT NOT NULL DEFAULT '';

WITH chain AS MATERIALIZED (
    SELECT id, lag(id) OVER (PARTITION BY sample_id ORDER BY sort_order, id) AS previous
    FROM stages
)
UPDATE stages SET parent_stage_id = (SELECT previous FROM chain WHERE chain.id = stages.id);
CREATE INDEX idx_stage_children ON stages(parent_stage_id, sort_order, id);

CREATE TRIGGER stage_parent_insert BEFORE INSERT ON stages
WHEN NEW.parent_stage_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM stages WHERE id = NEW.parent_stage_id AND sample_id = NEW.sample_id
)
BEGIN
    SELECT RAISE(ABORT, '父阶段必须属于同一样品');
END;

CREATE TRIGGER stage_parent_update BEFORE UPDATE OF parent_stage_id, sample_id ON stages
WHEN OLD.parent_stage_id IS NOT NEW.parent_stage_id OR OLD.sample_id <> NEW.sample_id
BEGIN
    SELECT RAISE(ABORT, '关联阶段必须属于同一样品') WHERE
        (NEW.parent_stage_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM stages WHERE id = NEW.parent_stage_id AND sample_id = NEW.sample_id
        )) OR EXISTS (
            SELECT 1 FROM stages WHERE parent_stage_id = NEW.id AND sample_id <> NEW.sample_id
        );
    SELECT RAISE(ABORT, '阶段不能形成循环') WHERE NEW.id IN (
        WITH RECURSIVE ancestry(id) AS (
            SELECT NEW.parent_stage_id
            UNION ALL SELECT s.parent_stage_id FROM stages s JOIN ancestry a ON s.id = a.id
        ) SELECT id FROM ancestry
    );
END;

-- Removing one stage keeps its successors and their records in the tree.
CREATE TRIGGER reconnect_stage_children BEFORE DELETE ON stages
WHEN EXISTS (SELECT 1 FROM samples WHERE id = OLD.sample_id)
BEGIN
    UPDATE stages SET parent_stage_id = OLD.parent_stage_id,
        branch_name = CASE WHEN branch_name = '' THEN OLD.branch_name ELSE branch_name END
    WHERE parent_stage_id = OLD.id;
END;
