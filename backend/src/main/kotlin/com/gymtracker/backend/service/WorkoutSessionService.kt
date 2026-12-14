package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.session.SessionRequestDto
import com.gymtracker.backend.web.dto.session.SessionResponseDto
import com.gymtracker.backend.web.dto.session.SessionSummaryDto
import com.gymtracker.backend.web.dto.session.StartSessionRequestDto

/** Logged sessions of one user. A session of another user gives 404. */
interface WorkoutSessionService {
    fun findAll(email: String): List<SessionSummaryDto>

    fun findById(email: String, id: Long): SessionResponseDto

    fun start(email: String, request: StartSessionRequestDto): SessionResponseDto

    fun update(email: String, id: Long, request: SessionRequestDto): SessionResponseDto

    fun finish(email: String, id: Long, addToProgram: Set<Long> = emptySet()): SessionResponseDto

    fun delete(email: String, id: Long)
}
