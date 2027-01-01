from django.db import transaction


def delete_document_file(sender, instance, **kwargs):
    """Remove the stored file once the delete commits. Django never deletes a
    FileField's file, so a folder or client cascade used to leave orphans on disk."""
    name = instance.file.name
    if not name:
        return
    storage = instance.file.storage

    def remove_if_unused():
        # A restore can reuse this path for another row before commit.
        if not sender._base_manager.using(kwargs.get('using')).filter(file=name).exists():
            storage.delete(name)

    transaction.on_commit(remove_if_unused, using=kwargs.get('using'))
