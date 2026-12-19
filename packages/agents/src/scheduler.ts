import type { EmployeeDefinition } from './types';

export interface AgentSchedule {
  employeeId: string;
  pattern: string;
  timezone: string;
}

/**
 * The schedule an employee declares, in the shape BullMQ's repeatable jobs take.
 * The worker registers these at boot, so a 24/7 employee is a cron entry plus a
 * queue consumer, not a human pressing a button.
 */
export function schedulesOf(employees: EmployeeDefinition[]): AgentSchedule[] {
  return employees
    .filter((employee): employee is EmployeeDefinition & { schedule: NonNullable<EmployeeDefinition['schedule']> } =>
      employee.schedule !== undefined,
    )
    .map((employee) => ({
      employeeId: employee.id,
      pattern: employee.schedule.pattern,
      timezone: employee.schedule.timezone,
    }));
}
