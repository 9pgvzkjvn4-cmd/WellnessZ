-- I8_082 A local variation records which universal version it was based on (stage S7), so a
-- guideline update can be merged three ways: base universal, new universal, local.
ALTER TABLE kb.PathwayVersion ADD BaseUniversalVersion int NULL;
GO
