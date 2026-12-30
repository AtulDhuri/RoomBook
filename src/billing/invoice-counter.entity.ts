import { Column, Entity, PrimaryColumn } from "typeorm";

/** Independent persistent counter per Indian financial year. */
@Entity({ name: "invoice_fy_counters", engine: "InnoDB" })
export class InvoiceFyCounter {
  @PrimaryColumn({ name: "financial_year", type: "char", length: "7" }) financialYear!: string;
  @Column({ name: "last_sequence", type: "int", unsigned: true }) lastSequence!: number;
  @Column({ name: "updated_at", type: "datetime", precision: 3 }) updatedAt!: Date;
}
