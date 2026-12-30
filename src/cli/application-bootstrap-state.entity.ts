import { Column, Entity, PrimaryColumn } from "typeorm";

export const APPLICATION_BOOTSTRAP_STATE_ID = 1;

@Entity({ name: "application_bootstrap_state", engine: "InnoDB" })
export class ApplicationBootstrapState {
  @PrimaryColumn({ name: "id", type: "tinyint" })
  id!: number;

  @Column({
    name: "initial_admin_completed_at",
    type: "datetime",
    precision: 3,
    nullable: true,
  })
  initialAdminCompletedAt!: Date | null;
}

export { ApplicationBootstrapState as ApplicationBootstrapStateEntity };
