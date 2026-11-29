package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.UserExerciseSetting
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface UserExerciseSettingRepository : JpaRepository<UserExerciseSetting, Long> {
    fun findAllByUserIdAndExerciseIdOrderByPosition(userId: UUID, exerciseId: Long): List<UserExerciseSetting>

    /** Loads the settings for all exercises of a workout in one query. */
    fun findAllByUserIdAndExerciseIdInOrderByPosition(userId: UUID, exerciseIds: Collection<Long>): List<UserExerciseSetting>

    /**
     * Deletes the rows at once, not at flush. Hibernate does inserts before deletes at flush,
     * so a derived delete followed by an insert with the same name breaks the unique name index.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM UserExerciseSetting s WHERE s.user.id = :userId AND s.exercise.id = :exerciseId")
    fun deleteAllForUserAndExercise(userId: UUID, exerciseId: Long): Int
}
