package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.overview.OverviewDto

interface OverviewService {
    /** The active program with its next day, the session in progress and the last sessions. */
    fun overview(email: String): OverviewDto
}
