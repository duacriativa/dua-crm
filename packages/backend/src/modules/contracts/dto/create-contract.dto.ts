import { ContractServiceType, ContractStatus } from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

// Todo campo precisa de decorator: o ValidationPipe global usa
// forbidNonWhitelisted, então campo sem decorator derruba a requisição (400).
export class CreateContractDto {
  @IsString()
  clientName: string;

  @IsOptional()
  @IsString()
  clientEmail?: string;

  @IsOptional()
  @IsString()
  clientPhone?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  asaasCustomerId?: string;

  @IsEnum(ContractServiceType)
  serviceType: ContractServiceType;

  @IsOptional()
  @IsEnum(ContractStatus)
  status?: ContractStatus;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  totalValue: number;

  @IsNumber()
  monthlyValue: number;

  @IsOptional()
  @IsInt()
  installments?: number;

  @IsString()
  signedAt: string; // ISO date string

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsString()
  clicksignDocId?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  cancellationReason?: string;

  /** Dia de vencimento combinado (1-31); fevereiro cai no último dia do mês. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dueDay?: number;

  @IsOptional() @IsInt() @Min(1) @Max(60)
  termMonths?: number;

  @IsOptional() @IsBoolean()
  autoRenew?: boolean;

  @IsOptional() @IsString()
  renewalAt?: string;

  @IsOptional() @IsString()
  nextAdjustmentAt?: string;

  @IsOptional() @IsString()
  adjustmentIndex?: string;

  @IsOptional() @IsNumber() @Min(0) @Max(100)
  adjustmentFloorPercent?: number;

  @IsOptional() @IsString()
  lastAdjustmentAt?: string;

  @IsOptional() @IsNumber() @Min(0)
  listValue?: number;
}
