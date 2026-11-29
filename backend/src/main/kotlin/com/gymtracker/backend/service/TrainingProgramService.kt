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
}
