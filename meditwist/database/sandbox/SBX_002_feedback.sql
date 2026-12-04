-- SBX_002 Optional feedback per tour step (stage S9). The note box tells people not to include
-- patient information.
CREATE TABLE sbx.Feedback (
    FeedbackId    uniqueidentifier NOT NULL CONSTRAINT PK_Feedback PRIMARY KEY,
    WorkspaceCode varchar(32)      NOT NULL,
    PersonaCode   varchar(32)      NOT NULL,
    TourStep      varchar(64)      NOT NULL,
    Rating        smallint         NOT NULL CONSTRAINT CK_Feedback_Rating CHECK (Rating IN (-1, 1)),
    Note          nvarchar(500)    NULL,
    CreatedUtc    datetime2(3)     NOT NULL CONSTRAINT DF_Feedback_Created DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_Feedback_Workspace ON sbx.Feedback (WorkspaceCode, CreatedUtc DESC);
GO
DENY UPDATE ON sbx.Feedback TO mt_app_role;
GO
