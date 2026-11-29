package com.gymtracker.backend.service

import com.gymtracker.backend.database.model.UserEntity
import com.gymtracker.backend.database.repository.UserEntityRepository
import org.springframework.http.HttpStatus
import org.springframework.web.server.ResponseStatusException

/** The user of the session. The session keeps the email as the principal name. */
fun UserEntityRepository.requireByEmail(email: String): UserEntity =
    findByEmailIgnoreCase(normalizeEmail(email))
        ?: throw ResponseStatusException(HttpStatus.UNAUTHORIZED, "Log in again.")
