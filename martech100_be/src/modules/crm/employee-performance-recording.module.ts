import { Module } from '@nestjs/common';
import { CrmAccessModule } from './crm-access.module';
import { EmployeePerformanceRecorder } from './employee-performance-recorder.service';
@Module({
  imports: [CrmAccessModule],
  providers: [EmployeePerformanceRecorder],
  exports: [EmployeePerformanceRecorder],
})
export class EmployeePerformanceRecordingModule {}
