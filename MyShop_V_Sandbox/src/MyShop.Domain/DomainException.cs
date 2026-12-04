namespace MyShop.Domain;

/// <summary>Business rule violation. Mapped to RFC 7807 problem details (400/409/422) by the API.</summary>
public class DomainException(string code, string message, int status = 422) : Exception(message)
{
    public string Code { get; } = code;
    public int Status { get; } = status;
}

public sealed class NotFoundException(string what) : DomainException("not_found", $"{what} was not found.", 404);
