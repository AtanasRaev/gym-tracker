package com.gymtracker.backend.service.impl

import com.gymtracker.backend.exception.FieldException
import org.springframework.http.HttpStatus

/**
 * Makes [current] match [requested]: it updates the items with a known ID, adds the items
 * without an ID, and removes the other items (orphanRemoval deletes them).
 * IDs of kept items stay the same. [owner] names the parent in the error message.
 */
internal fun <E, R> syncChildren(
    current: MutableList<E>,
    requested: List<R>,
    path: String,
    owner: String,
    idOf: (E) -> Long?,
    requestIdOf: (R) -> Long?,
    create: (R, Int) -> E,
    update: (E, R, Int, String) -> Unit
) {
    val byId = current.associateBy(idOf)
    val used = mutableSetOf<Long>()
    val result = requested.mapIndexed { i, r ->
        val itemPath = "$path[$i]"
        val id = requestIdOf(r)
        val item = if (id == null) {
            create(r, i)
        } else {
            if (!used.add(id)) {
                throw FieldException(HttpStatus.BAD_REQUEST, "$itemPath.id", "This item is in the request more than once.")
            }
            byId[id] ?: throw FieldException(HttpStatus.BAD_REQUEST, "$itemPath.id", "This item is not part of this $owner.")
        }
        update(item, r, i, itemPath)
        item
    }
    current.clear()
    current.addAll(result)
}
