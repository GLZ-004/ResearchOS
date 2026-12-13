-- Initialize in exactly the order of the existing project tree.
ALTER TABLE samples ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0
    CHECK (typeof(sort_order) = 'integer' AND sort_order >= 0);
WITH ranked AS MATERIALIZED (
    SELECT id, row_number() OVER (PARTITION BY project_id ORDER BY created_at, id) - 1 AS position
    FROM samples
)
UPDATE samples SET sort_order = (SELECT position FROM ranked WHERE ranked.id = samples.id);
CREATE INDEX idx_samples_project_order ON samples(project_id, sort_order, id);

-- The regular create, copy and transfer commands all append. Editing in place keeps position.
CREATE TRIGGER samples_append AFTER INSERT ON samples
BEGIN
    UPDATE samples SET sort_order = (
        SELECT COALESCE(MAX(sort_order), -1) + 1 FROM samples
        WHERE project_id = NEW.project_id AND id <> NEW.id
    ) WHERE id = NEW.id;
END;

CREATE TRIGGER samples_transfer AFTER UPDATE OF project_id ON samples
WHEN OLD.project_id <> NEW.project_id
BEGIN
    UPDATE samples SET sort_order = (
        SELECT COALESCE(MAX(sort_order), -1) + 1 FROM samples
        WHERE project_id = NEW.project_id AND id <> NEW.id
    ) WHERE id = NEW.id;
END;
