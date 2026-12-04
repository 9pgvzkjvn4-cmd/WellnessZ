-- S3: universal catalogue keyed by GTIN-14.
CREATE FUNCTION catalog.fn_GtinValid(@Gtin char(14))
RETURNS bit
WITH SCHEMABINDING
AS
BEGIN
    IF @Gtin IS NULL OR @Gtin LIKE '%[^0-9]%' OR LEN(@Gtin) <> 14 RETURN 0;
    DECLARE @i int = 1, @sum int = 0;
    WHILE @i <= 13
    BEGIN
        SET @sum += CAST(SUBSTRING(@Gtin, @i, 1) AS int) * CASE WHEN @i % 2 = 1 THEN 3 ELSE 1 END;
        SET @i += 1;
    END;
    RETURN CASE WHEN (10 - @sum % 10) % 10 = CAST(SUBSTRING(@Gtin, 14, 1) AS int) THEN 1 ELSE 0 END;
END;
GO
CREATE TABLE catalog.Product (
    Gtin            char(14)       NOT NULL CONSTRAINT PK_Product PRIMARY KEY,
    Name            nvarchar(200)  NOT NULL,
    Brand           nvarchar(120)  NOT NULL,
    BrickCode       int            NOT NULL,
    IsMedicine      bit            NOT NULL CONSTRAINT DF_Product_IsMedicine DEFAULT (0),
    Description     nvarchar(1000) NULL,
    Size            nvarchar(60)   NULL,
    ReferencePrice  decimal(19,4)  NOT NULL,
    Source          varchar(12)    NOT NULL,
    SourceRef       varchar(60)    NULL,
    CONSTRAINT CK_Product_Gtin CHECK (catalog.fn_GtinValid(Gtin) = 1),
    CONSTRAINT CK_Product_NotMedicine CHECK (IsMedicine = 0),
    CONSTRAINT CK_Product_RefPrice CHECK (ReferencePrice > 0),
    CONSTRAINT CK_Product_Source CHECK (Source IN ('OBF','Synthetic','Manual')),
    CONSTRAINT FK_Product_Brick FOREIGN KEY (BrickCode, IsMedicine) REFERENCES catalog.GpcBrick(BrickCode, IsMedicine)
);
GO
CREATE INDEX IX_Product_Brick ON catalog.Product(BrickCode);
CREATE INDEX IX_Product_Brand ON catalog.Product(Brand);
GO
CREATE TABLE catalog.ProductAttribute (
    Gtin            char(14)       NOT NULL CONSTRAINT PK_ProductAttribute PRIMARY KEY CONSTRAINT FK_ProductAttribute_Product REFERENCES catalog.Product(Gtin) ON DELETE CASCADE,
    Ingredients     nvarchar(max)  NULL,
    Allergens       nvarchar(400)  NULL,
    AgeMinMonths    int            NULL,
    AgeMaxMonths    int            NULL,
    Certifications  nvarchar(200)  NULL
);
GO
CREATE TABLE catalog.ProductImage (
    ImageId      int IDENTITY(1,1) NOT NULL CONSTRAINT PK_ProductImage PRIMARY KEY,
    Gtin         char(14)       NOT NULL CONSTRAINT FK_ProductImage_Product REFERENCES catalog.Product(Gtin) ON DELETE CASCADE,
    Url          nvarchar(400)  NOT NULL,
    SortOrder    int            NOT NULL CONSTRAINT DF_ProductImage_Sort DEFAULT (0),
    Attribution  nvarchar(200)  NULL
);
GO
CREATE INDEX IX_ProductImage_Gtin ON catalog.ProductImage(Gtin, SortOrder);
GO
