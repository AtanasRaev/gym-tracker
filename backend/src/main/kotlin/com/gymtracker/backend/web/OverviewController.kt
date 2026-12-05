package com.gymtracker.backend.web

import com.gymtracker.backend.service.OverviewService
import com.gymtracker.backend.web.dto.overview.OverviewDto
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/** The start page of the logged-in user. */
@RestController
@RequestMapping("/api/overview")
class OverviewController(
    private val overviewService: OverviewService
) {
    @GetMapping
    fun overview(authentication: Authentication): OverviewDto = overviewService.overview(authentication.name)
}
