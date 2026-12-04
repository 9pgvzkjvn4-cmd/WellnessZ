-- S3: GS1 GPC classification (segment > family > class > brick). Global, not tenant-owned.
CREATE SCHEMA catalog;
GO
CREATE TABLE catalog.GpcSegment (
    SegmentCode  int            NOT NULL CONSTRAINT PK_GpcSegment PRIMARY KEY,
    Title        nvarchar(200)  NOT NULL,
    IsMedicine   bit            NOT NULL CONSTRAINT DF_GpcSegment_IsMedicine DEFAULT (0),
    CONSTRAINT UQ_GpcSegment_Med UNIQUE (SegmentCode, IsMedicine)
);
GO
CREATE TABLE catalog.GpcFamily (
    FamilyCode   int            NOT NULL CONSTRAINT PK_GpcFamily PRIMARY KEY,
    SegmentCode  int            NOT NULL CONSTRAINT FK_GpcFamily_Segment REFERENCES catalog.GpcSegment(SegmentCode),
    Title        nvarchar(200)  NOT NULL
);
GO
CREATE TABLE catalog.GpcClass (
    ClassCode    int            NOT NULL CONSTRAINT PK_GpcClass PRIMARY KEY,
    FamilyCode   int            NOT NULL CONSTRAINT FK_GpcClass_Family REFERENCES catalog.GpcFamily(FamilyCode),
    Title        nvarchar(200)  NOT NULL
);
GO
-- SegmentCode + IsMedicine are carried down so the medicine exclusion can be declarative.
CREATE TABLE catalog.GpcBrick (
    BrickCode    int            NOT NULL CONSTRAINT PK_GpcBrick PRIMARY KEY,
    ClassCode    int            NOT NULL CONSTRAINT FK_GpcBrick_Class REFERENCES catalog.GpcClass(ClassCode),
    SegmentCode  int            NOT NULL,
    IsMedicine   bit            NOT NULL,
    Title        nvarchar(200)  NOT NULL,
    ReorderDays  int            NULL,
    CONSTRAINT FK_GpcBrick_SegmentMed FOREIGN KEY (SegmentCode, IsMedicine) REFERENCES catalog.GpcSegment(SegmentCode, IsMedicine),
    CONSTRAINT UQ_GpcBrick_Med UNIQUE (BrickCode, IsMedicine)
);
GO
