-- I8_080 Branding and locale keys (stage S3) and the calculator key (stage S8).
EXEC sp_set_session_context @key = N'ContentPublisher', @value = 1;

INSERT cfg.ConfigKey (KeyName, Description, ValueType, MinLayer, MaxLayer) VALUES
 ('branding.displayName',     N'Name shown in the header',              'string',     3, 3),
 ('branding.logoText',        N'Short text mark',                       'string',     3, 3),
 ('locale.enabledLanguages',  N'Languages offered in the switch',       'stringList', 2, 4),
 ('tools.calculators',        N'Calculators shown to a department',     'stringList', 5, 6);

INSERT cfg.ConfigObject (TenantId, LayerId, ScopeKey, KeyName, ValueJson, IsLocked, ModifiedBy) VALUES
 (NULL,1,N'*','branding.displayName',    N'"MediTwist"',0,N'system'),
 (NULL,1,N'*','branding.logoText',       N'"MT"',0,N'system'),
 (NULL,1,N'*','locale.enabledLanguages', N'["en"]',0,N'system'),
 (NULL,1,N'*','tools.calculators',       N'["bmi","map","bsa"]',0,N'system'),
 (NULL,2,N'IN','locale.enabledLanguages',N'["en","hi"]',0,N'system'),
 (NULL,2,N'AE','locale.enabledLanguages',N'["ar","en"]',0,N'system'),
 (NULL,2,N'SA','locale.enabledLanguages',N'["ar","en"]',0,N'system');

EXEC sp_set_session_context @key = N'ContentPublisher', @value = 0;
GO
