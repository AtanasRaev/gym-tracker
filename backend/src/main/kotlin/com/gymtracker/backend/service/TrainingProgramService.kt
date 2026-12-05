package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.program.ProgramRequestDto
import com.gymtracker.backend.web.dto.program.ProgramResponseDto
import com.gymtracker.backend.web.dto.program.ProgramSummaryDto

/** Programs of one user. A program of another user gives 404, the same as a program that does not exist. */
interface TrainingProgramService {
    fun findAll(email: String): List<ProgramSummaryDto>

    fun findById(email: String, id: Long): ProgramResponseDto

    fun create(email: String, request: ProgramRequestDto): ProgramResponseDto

    fun update(email: String, id: Long, request: ProgramRequestDto): ProgramResponseDto

    fun delete(email: String, id: Long)

    /**
     * Makes the program the active program of the user. The program that was active before is
     * no longer active. An archived program cannot be active (409).
     */
    fun activate(email: String, id: Long): ProgramResponseDto

    /** The program is no longer active. Then the user has no active program. */
    fun deactivate(email: String, id: Long): ProgramResponseDto
}
