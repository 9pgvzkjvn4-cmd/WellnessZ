-- I7_071 Configuration keys with their universal (product) defaults and country defaults.
-- Universal and Country rows have a NULL tenant, so this script runs as the content publisher.
EXEC sp_set_session_context @key = N'ContentPublisher', @value = 1;

INSERT cfg.ConfigKey (KeyName, Description, ValueType, MinLayer, MaxLayer) VALUES
 ('locale.language',       N'Interface and content language',      'language',   2, 7),
 ('locale.units.glucose',  N'Glucose units: mg/dL or mmol/L',      'string',     2, 4),
 ('guideline.precedence',  N'Ordered list of guideline bodies',    'stringList', 2, 3),
 ('branding.primaryColour',N'Primary colour (hex)',                'colour',     3, 4),
 ('escalation.onCallPhone',N'Local on-call number',                'phone',      4, 6),
 ('home.layout',           N'Ordered home-screen tiles',           'stringList', 5, 7),
 ('offline.packs',         N'Pathway codes in the offline pack (empty means every pathway of the department)', 'stringList', 6, 6),
 ('voice.speed',           N'Listen playback speed',               'number',     1, 7);

INSERT cfg.ConfigObject (TenantId, LayerId, ScopeKey, KeyName, ValueJson, IsLocked, ModifiedBy) VALUES
 (NULL,1,N'*','locale.language',       N'"en"',0,N'system'),
 (NULL,1,N'*','locale.units.glucose',  N'"mmol/L"',0,N'system'),
 (NULL,1,N'*','guideline.precedence',  N'["WHO"]',0,N'system'),
 (NULL,1,N'*','branding.primaryColour',N'"#0B6B57"',0,N'system'),
 (NULL,1,N'*','escalation.onCallPhone',N'"Not set"',0,N'system'),
 (NULL,1,N'*','home.layout',           N'["search","pathways","tools","contacts","updates"]',0,N'system'),
 (NULL,1,N'*','offline.packs',         N'[]',0,N'system'),
 (NULL,1,N'*','voice.speed',           N'1.0',0,N'system'),
 -- Country defaults (illustrative).
 (NULL,2,N'GB','guideline.precedence', N'["NICE","SIGN","WHO"]',0,N'system'),
 (NULL,2,N'IN','guideline.precedence', N'["ICMR","NHM-IN","WHO"]',0,N'system'),
 (NULL,2,N'IN','locale.units.glucose', N'"mg/dL"',0,N'system'),
 (NULL,2,N'US','locale.units.glucose', N'"mg/dL"',0,N'system'),
 (NULL,2,N'US','guideline.precedence', N'["AHA","ACC","ADA","CDC"]',0,N'system'),
 (NULL,2,N'AE','guideline.precedence', N'["MOHAP-AE","WHO"]',0,N'system'),
 (NULL,2,N'AE','locale.language',      N'"ar"',0,N'system'),
 (NULL,2,N'SA','guideline.precedence', N'["SCFHS-SA","WHO"]',0,N'system'),
 (NULL,2,N'SA','locale.language',      N'"ar"',0,N'system'),
 (NULL,2,N'AU','guideline.precedence', N'["NHMRC-AU","WHO"]',0,N'system');

EXEC sp_set_session_context @key = N'ContentPublisher', @value = 0;
GO
